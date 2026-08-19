/**
 * ============================================================================
 * ПРИВАТНЫЙ БЕКЕНД ДЛЯ ВОВЫ И ТАНИ (Node.js + Express + Socket.IO + Multer)
 * ============================================================================
 * Как запустить за 2 шага:
 * 1) В терминале на ноутбуке: `npm install` && `npm start` (сервер запустится на порту 3000)
 * 2) В другом терминале пробросить порт: `ngrok http 3000` (или `cloudflared tunnel --url http://localhost:3000`)
 *    -> Скопируйте полученную ссылку (например: https://xyz.ngrok-free.app) в приложение на телефонах!
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'DELETE', 'PUT']
  }
});

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');

// Создаем папку для картинок, если ее нет
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Настройка Multer для сохранения загруженных файлов
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.png';
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `${file.fieldname}-${uniqueSuffix}${ext}`);
  }
});
const upload = multer({ storage });

// Начальное состояние базы данных (хранится в data.json)
let db = {
  calendar: [
    {
      id: 'demo-1',
      title: 'Годовщина первого свидания ❤️',
      date: '2026-09-15',
      time: '19:00',
      description: 'Столик в любимом ресторане',
      target: 'ALL', // 'ALL' | 'VOVA' | 'TANYA'
      createdBy: 'Вова',
      createdAt: new Date().toISOString()
    }
  ],
  passwords: [
    {
      id: 'demo-pass-1',
      service: 'Wi-Fi Дома',
      login: 'Home_Sweet_Home',
      password: 'LoveAndPeace2026!',
      category: 'Дом',
      notes: 'Роутер в прихожей',
      updatedBy: 'Вова',
      updatedAt: new Date().toISOString()
    }
  ],
  images: [],
  latestDrawing: null,
  moods: {} // { "Вова": "🥰", "Таня": "😴" }
};

// Загрузка данных из файла при старте
function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      db = JSON.parse(raw);
      if (!db.calendar) db.calendar = [];
      if (!db.passwords) db.passwords = [];
      if (!db.images) db.images = [];
      if (!db.moods) db.moods = {};
      console.log('✅ База данных data.json успешно загружена');
    } else {
      saveData();
    }
  } catch (err) {
    console.error('⚠️ Ошибка чтения data.json:', err);
  }
}

// Сохранение данных на диск
function saveData() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), 'utf-8');
  } catch (err) {
    console.error('⚠️ Ошибка сохранения в data.json:', err);
  }
}

loadData();

// Middleware
app.use(cors());
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, ngrok-skip-browser-warning, User-Agent');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
// Статическая раздача загруженных картинок и рисунков
app.use('/uploads', express.static(UPLOADS_DIR));

// -------------------------------------------------------------
// 1. СТАТУС СЕРВЕРА
// -------------------------------------------------------------
app.get('/api/status', (req, res) => {
  res.json({
    status: 'online',
    message: 'Сервер Вовы и Тани работает отлично! 💖',
    time: new Date().toISOString(),
    stats: {
      calendarEvents: db.calendar.length,
      passwords: db.passwords.length,
      images: db.images.length,
      hasDrawing: !!db.latestDrawing
    }
  });
});

// -------------------------------------------------------------
// 2. КАЛЕНДАРЬ
// -------------------------------------------------------------
// Получить все события
app.get('/api/calendar', (req, res) => {
  res.json(db.calendar);
});

// Добавить событие
app.post('/api/calendar', (req, res) => {
  const { title, date, time, description, target, createdBy } = req.body;
  if (!title || !date) {
    return res.status(400).json({ error: 'Поля title и date обязательны' });
  }

  const newEvent = {
    id: 'cal_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    title: String(title).trim(),
    date: String(date).trim(),
    time: time ? String(time).trim() : '',
    description: description ? String(description).trim() : '',
    target: target || 'ALL', // 'ALL' | 'VOVA' | 'TANYA'
    createdBy: createdBy || 'Аноним',
    createdAt: new Date().toISOString()
  };

  db.calendar.unshift(newEvent);
  saveData();

  // Оповещаем телефоны в реальном времени через WebSocket
  io.emit('calendar_updated', newEvent);

  res.status(201).json(newEvent);
});

// Очистить весь календарь (или только графики/события)
app.delete('/api/calendar', (req, res) => {
  const { type } = req.query; // 'shifts' | 'events' | undefined (all)
  if (type === 'shifts') {
    db.calendar = db.calendar.filter(item => !item.title.startsWith('[График]'));
  } else if (type === 'events') {
    db.calendar = db.calendar.filter(item => item.title.startsWith('[График]'));
  } else {
    db.calendar = [];
  }
  saveData();
  io.emit('calendar_updated', {});
  res.json({ success: true, message: 'Календарь успешно очищен' });
});

// Удалить событие
app.delete('/api/calendar/:id', (req, res) => {
  const { id } = req.params;
  const initialLength = db.calendar.length;
  db.calendar = db.calendar.filter(item => item.id !== id);

  if (db.calendar.length !== initialLength) {
    saveData();
    io.emit('calendar_deleted', { id });
    res.json({ success: true, message: 'Событие удалено' });
  } else {
    res.status(404).json({ error: 'Событие не найдено' });
  }
});

// -------------------------------------------------------------
// 3. ХРАНИЛИЩЕ ПАРОЛЕЙ
// -------------------------------------------------------------
// Получить все пароли
app.get('/api/passwords', (req, res) => {
  res.json(db.passwords);
});

// Добавить или обновить пароль
app.post('/api/passwords', (req, res) => {
  const { id, service, login, password, category, notes, updatedBy } = req.body;
  if (!service || !password) {
    return res.status(400).json({ error: 'Поля service и password обязательны' });
  }

  let item;
  if (id) {
    // Обновление существующего
    const index = db.passwords.findIndex(p => p.id === id);
    if (index !== -1) {
      item = {
        ...db.passwords[index],
        service: service.trim(),
        login: (login || '').trim(),
        password: password.trim(),
        category: (category || 'Общие').trim(),
        notes: (notes || '').trim(),
        updatedBy: updatedBy || 'Вова/Таня',
        updatedAt: new Date().toISOString()
      };
      db.passwords[index] = item;
    }
  }

  if (!item) {
    // Создание нового
    item = {
      id: 'pwd_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      service: service.trim(),
      login: (login || '').trim(),
      password: password.trim(),
      category: (category || 'Общие').trim(),
      notes: (notes || '').trim(),
      updatedBy: updatedBy || 'Вова/Таня',
      updatedAt: new Date().toISOString()
    };
    db.passwords.unshift(item);
  }

  saveData();
  io.emit('passwords_updated', item);
  res.status(201).json(item);
});

// Удалить пароль
app.delete('/api/passwords/:id', (req, res) => {
  const { id } = req.params;
  const initialLength = db.passwords.length;
  db.passwords = db.passwords.filter(item => item.id !== id);

  if (db.passwords.length !== initialLength) {
    saveData();
    io.emit('passwords_deleted', { id });
    res.json({ success: true, message: 'Пароль удален' });
  } else {
    res.status(404).json({ error: 'Пароль не найден' });
  }
});

// -------------------------------------------------------------
// 4. ОБМЕН ФОТОГРАФИЯМИ И КАРТИНКАМИ
// -------------------------------------------------------------
// Получить список фото
app.get('/api/images', (req, res) => {
  res.json(db.images);
});

// Загрузить новое фото
app.post('/api/images', upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Файл картинки не найден' });
  }

  const { caption, sender } = req.body;
  const newImage = {
    id: 'img_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    filename: req.file.filename,
    url: `/uploads/${req.file.filename}`,
    caption: (caption || '').trim(),
    sender: sender || 'Любимый человек',
    createdAt: new Date().toISOString()
  };

  db.images.unshift(newImage);
  saveData();

  io.emit('new_image', newImage);
  res.status(201).json(newImage);
});

// Удалить фото
app.delete('/api/images/:id', (req, res) => {
  const { id } = req.params;
  const imgIndex = db.images.findIndex(item => item.id === id);

  if (imgIndex !== -1) {
    const img = db.images[imgIndex];
    // Удаляем файл с диска
    const filePath = path.join(UPLOADS_DIR, img.filename);
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (e) {
        console.error('Ошибка удаления файла картинки:', e);
      }
    }

    db.images.splice(imgIndex, 1);
    saveData();

    io.emit('image_deleted', { id });
    res.json({ success: true, message: 'Картинка удалена' });
  } else {
    res.status(404).json({ error: 'Картинка не найдена' });
  }
});

// -------------------------------------------------------------
// 5. ЖИВОЙ ВИДЖЕТ-РИСОВАЛКА ДЛЯ РАБОЧЕГО СТОЛА
// -------------------------------------------------------------
// Получить последний актуальный рисунок для виджета
app.get('/api/drawing/latest', (req, res) => {
  if (!db.latestDrawing) {
    return res.json({
      hasDrawing: false,
      message: 'Пока еще нет рисунков. Нарисуйте первый!'
    });
  }
  res.json({
    hasDrawing: true,
    ...db.latestDrawing
  });
});

// Отправить новый рисунок от Вовы или Тани
app.post('/api/drawing', upload.single('drawing'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Файл рисунка не прикреплен' });
  }

  const { sender, note } = req.body;
  const drawingData = {
    id: 'draw_' + Date.now(),
    filename: req.file.filename,
    url: `/uploads/${req.file.filename}`,
    sender: sender || 'Вторая половинка',
    note: (note || '').trim(),
    updatedAt: new Date().toISOString()
  };

  db.latestDrawing = drawingData;
  saveData();

  console.log(`🎨 Получен новый рисунок от [${drawingData.sender}]: ${drawingData.url}`);

  // Мгновенно оповещаем второй телефон для обновления виджета и экрана
  io.emit('drawing_updated', drawingData);

  res.status(201).json(drawingData);
});

// -------------------------------------------------------------
// 6. СИГНАЛ ЛЮБВИ "Я ТЕБЯ ЛЮБЛЮ!"
// -------------------------------------------------------------
app.post('/api/love', (req, res) => {
  const { sender, message } = req.body;
  const loveData = {
    id: 'love_' + Date.now(),
    sender: sender || 'Вторая половинка',
    message: message || `${sender || 'Любимый человек'} говорит: «Я тебя люблю!»`,
    timestamp: new Date().toISOString()
  };

  db.latestLove = loveData;
  saveData();

  console.log(`💖 Любовный сигнал от [${loveData.sender}]!`);
  io.emit('love_signal', loveData);
  res.json({ success: true, love: loveData, ...loveData });
});

app.get('/api/love/latest', (req, res) => {
  if (db.latestLove) {
    res.json({
      success: true,
      hasLove: true,
      love: db.latestLove,
      ...db.latestLove
    });
  } else {
    res.json({
      success: true,
      hasLove: false,
      love: null
    });
  }
});

// -------------------------------------------------------------
// 7. НАСТРОЕНИЕ (ДЛЯ ВИДЖЕТА)
// -------------------------------------------------------------
app.get('/api/mood', (req, res) => {
  if (!db.moods) db.moods = {};
  res.json(db.moods);
});

app.post('/api/mood', (req, res) => {
  const { user, mood } = req.body;
  if (!db.moods) db.moods = {};
  
  const moodVal = mood || '😐';
  db.moods[user] = {
    mood: moodVal,
    updatedAt: new Date().toISOString()
  };
  
  saveData();
  console.log(`🎭 Настроение [${user}] обновлено: ${moodVal}`);
  
  io.emit('mood_updated', {
    user,
    mood: db.moods[user],
    moodValue: moodVal
  });
  res.json({ success: true, moods: db.moods });
});

// -------------------------------------------------------------
// WebSocket подключение
// -------------------------------------------------------------
io.on('connection', (socket) => {
  console.log('📱 Подключился клиент (телефон):', socket.id);

  socket.on('disconnect', () => {
    console.log('❌ Отключился клиент:', socket.id);
  });
});

// -------------------------------------------------------------
// Запуск сервера
// -------------------------------------------------------------
server.listen(PORT, '0.0.0.0', () => {
  console.log('====================================================');
  console.log(`🚀 Сервер Вовы и Тани успешно запущен на порту ${PORT}`);
  console.log(`📡 Локальный адрес: http://localhost:${PORT}`);
  console.log('👉 Для доступа с улицы запусти: ngrok http 3000');
  console.log('====================================================');
});
