/**
 * LumenTree Solar Pro - Backend Server
 * Real-time MQTT + HTTP API for Lumentree Inverters
 * NO DEMO MODE - Only Real Data
 */

const express = require('express');
const cors = require('cors');
const axios = require('axios');
const mqtt = require('mqtt');
const { Server } = require('socket.io');
const http = require('http');
const NodeCache = require('node-cache');
const path = require('path');

require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// Configuration
const PORT = process.env.PORT || 3000;
const MQTT_BROKER = 'mqtt://lesvr.suntcn.com';
const MQTT_PORT = 1886;
const MQTT_USERNAME = 'lightearth';
const MQTT_PASSWORD = 'le*20180530';
const API_BASE_URL = 'http://lesvr.suntcn.com/lesvr';

// Cache for tokens and data
const cache = new NodeCache({ stdTTL: 600, checkperiod: 120 });

// Active MQTT connections per device
const mqttClients = new Map();
const deviceData = new Map();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API Headers
const getDefaultHeaders = () => ({
  'versionCode': '1.6.3',
  'platform': '2',
  'wifiStatus': '1',
  'User-Agent': 'Mozilla/5.0 (Linux; Android 10; SM-G970F) AppleWebKit/537.36',
  'Accept': 'application/json',
  'Accept-Language': 'en-US,en;q=0.9'
});

// ============ API Functions ============

// Get server time
async function getServerTime() {
  try {
    const response = await axios.get(`${API_BASE_URL}/getServerTime`, {
      headers: getDefaultHeaders(),
      timeout: 10000
    });
    return response.data?.data?.serverTime;
  } catch (error) {
    console.error('Error getting server time:', error.message);
    return null;
  }
}

// Get authentication token
async function getToken(deviceId) {
  const cacheKey = `token_${deviceId}`;
  const cachedToken = cache.get(cacheKey);
  if (cachedToken) return cachedToken;

  try {
    const serverTime = await getServerTime();
    if (!serverTime) {
      throw new Error('Cannot get server time');
    }

    const response = await axios.post(`${API_BASE_URL}/shareDevices`, 
      `deviceIds=${deviceId}&serverTime=${serverTime}`,
      {
        headers: {
          ...getDefaultHeaders(),
          'Content-Type': 'application/x-www-form-urlencoded',
          'source': '2'
        },
        timeout: 10000
      }
    );

    const token = response.data?.data?.token;
    if (token) {
      cache.set(cacheKey, token, 600);
      console.log(`✅ Token obtained for device ${deviceId}`);
    }
    return token;
  } catch (error) {
    console.error('Error getting token:', error.message);
    return null;
  }
}

// Get device info
async function getDeviceInfo(deviceId, token) {
  try {
    const response = await axios.post(`${API_BASE_URL}/getDevice`,
      `snName=${deviceId}&onlineStatus=1`,
      {
        headers: {
          ...getDefaultHeaders(),
          'Content-Type': 'application/x-www-form-urlencoded',
          'Authorization': token
        },
        timeout: 10000
      }
    );
    return response.data?.data?.devices?.[0] || null;
  } catch (error) {
    console.error('Error getting device info:', error.message);
    return null;
  }
}

// Get PV day data
async function getPVDayData(deviceId, queryDate, token) {
  try {
    const response = await axios.get(`${API_BASE_URL}/getPVDayData`, {
      params: { deviceId, queryDate },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 10000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting PV data:', error.message);
    return null;
  }
}

// Get battery day data
async function getBatDayData(deviceId, queryDate, token) {
  try {
    const response = await axios.get(`${API_BASE_URL}/getBatDayData`, {
      params: { deviceId, queryDate },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 10000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting battery data:', error.message);
    return null;
  }
}

// Get other day data (grid, load)
async function getOtherDayData(deviceId, queryDate, token) {
  try {
    const response = await axios.get(`${API_BASE_URL}/getOtherDayData`, {
      params: { deviceId, queryDate },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 10000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting other data:', error.message);
    return null;
  }
}

// Get year data
async function getYearData(deviceId, year, token) {
  try {
    const response = await axios.get(`${API_BASE_URL}/getYearData`, {
      params: { deviceId, year },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 10000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting year data:', error.message);
    return null;
  }
}

// Get month data
async function getMonthData(deviceId, year, month, token) {
  try {
    const response = await axios.get(`${API_BASE_URL}/getMonthData`, {
      params: { deviceId, year, month },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 10000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting month data:', error.message);
    return null;
  }
}

// ============ MQTT Functions ============

// Parse Modbus response
function parseModbusResponse(hexData) {
  if (!hexData || hexData.length < 10) return null;
  
  try {
    const slaveId = parseInt(hexData.slice(0, 2), 16);
    const funcCode = parseInt(hexData.slice(2, 4), 16);
    const byteCount = parseInt(hexData.slice(4, 6), 16);
    const dataHex = hexData.slice(6, 6 + byteCount * 2);
    
    const registers = [];
    for (let i = 0; i < dataHex.length; i += 4) {
      const regValue = parseInt(dataHex.slice(i, i + 4), 16);
      registers.push(regValue);
    }
    
    const data = {};
    
    if (registers.length >= 95) {
      data.deviceStatus = registers[0];
      data.faultCode = registers[1];
      data.warningCode = registers[2];
      
      data.pv1Voltage = registers[3] / 10;
      data.pv1Current = registers[4] / 10;
      data.pv1Power = registers[5];
      data.pv2Voltage = registers[6] / 10;
      data.pv2Current = registers[7] / 10;
      data.pv2Power = registers[8];
      data.pvPower = registers[9];
      
      data.batteryVoltage = registers[10] / 10;
      data.batteryCurrent = (registers[11] > 32767 ? registers[11] - 65536 : registers[11]) / 10;
      data.batteryPower = registers[12] > 32767 ? registers[12] - 65536 : registers[12];
      data.batterySOC = registers[13];
      data.batteryStatus = registers[14];
      data.batteryType = registers[15];
      data.batteryTemp = registers[16] - 40;
      
      data.gridVoltage = registers[20] / 10;
      data.gridFrequency = registers[21] / 100;
      data.gridPower = registers[22] > 32767 ? registers[22] - 65536 : registers[22];
      data.gridStatus = registers[23];
      
      data.acOutputVoltage = registers[30] / 10;
      data.acOutputFrequency = registers[31] / 100;
      data.acOutputPower = registers[32];
      data.acOutputApparentPower = registers[33];
      
      data.loadPower = registers[40];
      data.homeLoadPower = registers[41];
      data.totalLoadPower = data.loadPower + data.homeLoadPower;
      
      data.inverterTemp = registers[50] - 40;
      data.dcTransformerTemp = registers[51] - 40;
      
      data.pvEnergyToday = registers[60] / 10;
      data.pvEnergyTotal = (registers[61] * 65536 + registers[62]) / 10;
      data.batteryChargeToday = registers[63] / 10;
      data.batteryDischargeToday = registers[64] / 10;
      data.gridInToday = registers[65] / 10;
      data.gridOutToday = registers[66] / 10;
      data.loadToday = registers[67] / 10;
      
      data.deviceType = registers[80];
      data.controllerVersion = `${registers[81]}.${registers[82]}`;
      data.masterSlaveStatus = registers[83];
      data.upsMode = registers[84] === 1;
    }
    
    data.online = true;
    data.lastUpdate = Date.now();
    
    return data;
  } catch (error) {
    console.error('Error parsing Modbus response:', error);
    return null;
  }
}

// Generate Modbus read command
function generateModbusReadCommand(slaveId, funcCode, startAddr, numRegs) {
  const buffer = Buffer.alloc(6);
  buffer.writeUInt8(slaveId, 0);
  buffer.writeUInt8(funcCode, 1);
  buffer.writeUInt16BE(startAddr, 2);
  buffer.writeUInt16BE(numRegs, 4);
  
  let crc = 0xFFFF;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let j = 0; j < 8; j++) {
      if (crc & 0x0001) {
        crc = (crc >> 1) ^ 0xA001;
      } else {
        crc = crc >> 1;
      }
    }
  }
  
  const result = Buffer.alloc(8);
  buffer.copy(result);
  result.writeUInt16LE(crc, 6);
  
  return result.toString('hex');
}

// Track MQTT error count to reduce spam
const mqttErrorCount = new Map();
const MQTT_MAX_ERRORS = 3; // Only log first 3 errors

// Connect to MQTT for a device
function connectMQTT(deviceSN, deviceId) {
  const clientKey = deviceSN;
  
  if (mqttClients.has(clientKey)) {
    return mqttClients.get(clientKey);
  }
  
  const clientId = `lumentree-pro-${deviceId}-${Date.now()}`;
  const subTopic = `le/ess/${deviceSN}/notify`;
  const pubTopic = `le/ess/${deviceSN}/set`;
  
  console.log(`🔌 Connecting MQTT for device ${deviceSN}...`);
  console.log(`   Broker: ${MQTT_BROKER}:${MQTT_PORT}`);
  
  // Reset error count
  mqttErrorCount.set(deviceSN, 0);
  
  const client = mqtt.connect(MQTT_BROKER, {
    port: MQTT_PORT,
    username: MQTT_USERNAME,
    password: MQTT_PASSWORD,
    clientId: clientId,
    keepalive: 60,
    reconnectPeriod: 30000, // Reconnect every 30s instead of 5s
    connectTimeout: 15000
  });
  
  client.on('connect', () => {
    console.log(`✅ MQTT connected for ${deviceSN}`);
    mqttErrorCount.set(deviceSN, 0); // Reset on success
    
    // Notify frontend MQTT is connected
    io.to(`device_${deviceSN}`).emit('mqttStatus', { connected: true });
    
    client.subscribe(subTopic, { qos: 0 }, (err) => {
      if (err) {
        console.error(`❌ Subscribe error for ${deviceSN}:`, err);
      } else {
        console.log(`✅ Subscribed to ${subTopic}`);
        const readCmd = generateModbusReadCommand(1, 3, 0, 95);
        client.publish(pubTopic, Buffer.from(readCmd, 'hex'));
      }
    });
  });
  
  client.on('message', (topic, message) => {
    const hexData = message.toString('hex');
    const parsed = parseModbusResponse(hexData);
    
    if (parsed) {
      console.log(`✅ Real-time: PV=${parsed.pvPower}W, SOC=${parsed.batterySOC}%, Grid=${parsed.gridPower}W`);
      deviceData.set(deviceSN, parsed);
      io.to(`device_${deviceSN}`).emit('deviceData', {
        deviceSN,
        data: parsed
      });
    }
  });
  
  client.on('error', (err) => {
    const errorCount = (mqttErrorCount.get(deviceSN) || 0) + 1;
    mqttErrorCount.set(deviceSN, errorCount);
    
    // Only log first few errors to reduce spam
    if (errorCount <= MQTT_MAX_ERRORS) {
      console.error(`❌ MQTT error for ${deviceSN} (${errorCount}/${MQTT_MAX_ERRORS}):`, err.message);
    } else if (errorCount === MQTT_MAX_ERRORS + 1) {
      console.log(`⚠️ MQTT errors suppressed for ${deviceSN}. Will retry silently...`);
    }
    
    // Only notify frontend once
    if (errorCount === 1) {
      io.to(`device_${deviceSN}`).emit('mqttStatus', { 
        connected: false, 
        error: 'MQTT server không khả dụng. Dữ liệu thống kê vẫn hoạt động qua HTTP API.'
      });
    }
  });
  
  client.on('close', () => {
    const errorCount = mqttErrorCount.get(deviceSN) || 0;
    if (errorCount <= MQTT_MAX_ERRORS) {
      console.log(`🔌 MQTT disconnected for ${deviceSN}`);
    }
  });
  
  client.on('reconnect', () => {
    const errorCount = mqttErrorCount.get(deviceSN) || 0;
    if (errorCount <= MQTT_MAX_ERRORS) {
      console.log(`🔄 MQTT reconnecting for ${deviceSN}...`);
    }
  });
  
  // Set up periodic data requests (only when connected)
  const requestInterval = setInterval(() => {
    if (client.connected) {
      const readCmd = generateModbusReadCommand(1, 3, 0, 95);
      client.publish(pubTopic, Buffer.from(readCmd, 'hex'));
    }
  }, 5000);
  
  client.requestInterval = requestInterval;
  client.pubTopic = pubTopic;
  
  mqttClients.set(clientKey, client);
  return client;
}

// ============ API Routes ============

// Get device info and start monitoring
app.get('/api/device/:deviceId', async (req, res) => {
  try {
    const { deviceId } = req.params;
    console.log(`\n📱 Device request: ${deviceId}`);
    
    const token = await getToken(deviceId);
    
    if (!token) {
      console.log(`❌ Failed to get token for ${deviceId}`);
      return res.status(401).json({ 
        success: false, 
        error: 'Không thể xác thực. Vui lòng kiểm tra Device ID và kết nối mạng.' 
      });
    }
    
    const deviceInfo = await getDeviceInfo(deviceId, token);
    
    if (!deviceInfo) {
      console.log(`❌ Device not found: ${deviceId}`);
      return res.status(404).json({ 
        success: false, 
        error: 'Không tìm thấy thiết bị. Vui lòng kiểm tra Device ID.' 
      });
    }
    
    console.log(`✅ Device found: ${deviceInfo.deviceId || deviceId}`);
    
    // Start MQTT monitoring
    const deviceSN = deviceInfo.deviceId || deviceId;
    connectMQTT(deviceSN, deviceId);
    
    res.json({
      success: true,
      device: deviceInfo,
      realtimeData: deviceData.get(deviceSN) || null
    });
  } catch (error) {
    console.error('❌ Error:', error);
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Get real-time data
app.get('/api/device/:deviceId/realtime', (req, res) => {
  const { deviceId } = req.params;
  const data = deviceData.get(deviceId);
  
  if (data) {
    res.json({ success: true, data });
  } else {
    res.json({ success: false, message: 'Chưa có dữ liệu realtime. Đang chờ kết nối MQTT...' });
  }
});

// Get daily statistics
app.get('/api/device/:deviceId/daily', async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { date } = req.query;
    const queryDate = date || new Date().toISOString().split('T')[0];
    
    const token = await getToken(deviceId);
    if (!token) {
      return res.status(401).json({ success: false, error: 'Authentication failed' });
    }
    
    const [pvData, batData, otherData] = await Promise.all([
      getPVDayData(deviceId, queryDate, token),
      getBatDayData(deviceId, queryDate, token),
      getOtherDayData(deviceId, queryDate, token)
    ]);
    
    if (!pvData && !batData && !otherData) {
      return res.json({ 
        success: false, 
        message: 'Không có dữ liệu cho ngày này',
        date: queryDate 
      });
    }
    
    const pvGeneration = pvData?.pv?.tableValue ? pvData.pv.tableValue / 10 : 0;
    const pvSeries = pvData?.pv?.tableValueInfo || [];
    
    let batteryCharge = 0, batteryDischarge = 0;
    if (batData?.bats && batData.bats.length >= 2) {
      batteryCharge = batData.bats[0]?.tableValue ? batData.bats[0].tableValue / 10 : 0;
      batteryDischarge = batData.bats[1]?.tableValue ? batData.bats[1].tableValue / 10 : 0;
    }
    const batterySeries = batData?.tableValueInfo || [];
    
    const gridIn = otherData?.grid?.tableValue ? otherData.grid.tableValue / 10 : 0;
    const gridSeries = otherData?.grid?.tableValueInfo || [];
    const homeLoad = otherData?.homeload?.tableValue ? otherData.homeload.tableValue / 10 : 0;
    const loadSeries = otherData?.homeload?.tableValueInfo || [];
    const essentialLoad = otherData?.essentialLoad?.tableValue ? otherData.essentialLoad.tableValue / 10 : 0;
    const essentialSeries = otherData?.essentialLoad?.tableValueInfo || [];
    
    const convertToHourlyKwh = (series) => {
      const hourly = new Array(24).fill(0);
      series.forEach((value, index) => {
        const hour = Math.floor(index / 12);
        if (hour < 24) {
          hourly[hour] += (value * 5 / 60) / 1000;
        }
      });
      return hourly;
    };
    
    res.json({
      success: true,
      date: queryDate,
      summary: {
        pvGeneration,
        batteryCharge,
        batteryDischarge,
        gridIn,
        homeLoad,
        essentialLoad,
        totalLoad: homeLoad + essentialLoad,
        selfConsumption: pvGeneration > 0 ? ((pvGeneration - gridIn) / pvGeneration * 100).toFixed(1) : 0
      },
      charts: {
        pv: convertToHourlyKwh(pvSeries),
        battery: convertToHourlyKwh(batterySeries),
        grid: convertToHourlyKwh(gridSeries),
        load: convertToHourlyKwh(loadSeries),
        essential: convertToHourlyKwh(essentialSeries)
      },
      rawSeries: {
        pv: pvSeries,
        battery: batterySeries,
        grid: gridSeries,
        load: loadSeries,
        essential: essentialSeries
      }
    });
  } catch (error) {
    console.error('Error getting daily stats:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get monthly statistics
app.get('/api/device/:deviceId/monthly', async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { year, month } = req.query;
    const queryYear = parseInt(year) || new Date().getFullYear();
    const queryMonth = parseInt(month) || new Date().getMonth() + 1;
    
    const token = await getToken(deviceId);
    if (!token) {
      return res.status(401).json({ success: false, error: 'Authentication failed' });
    }
    
    const data = await getMonthData(deviceId, queryYear, queryMonth, token);
    
    if (!data) {
      return res.json({ 
        success: false, 
        message: 'Không có dữ liệu cho tháng này',
        year: queryYear,
        month: queryMonth
      });
    }
    
    const convertArray = (arr) => arr ? arr.map(v => v / 10) : [];
    
    res.json({
      success: true,
      year: queryYear,
      month: queryMonth,
      data: {
        pv: convertArray(data.pv?.tableValueInfo),
        grid: convertArray(data.grid?.tableValueInfo),
        load: convertArray(data.homeload?.tableValueInfo),
        essential: convertArray(data.essentialLoad?.tableValueInfo),
        battery: convertArray(data.bat?.tableValueInfo)
      }
    });
  } catch (error) {
    console.error('Error getting monthly stats:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get yearly statistics
app.get('/api/device/:deviceId/yearly', async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { year } = req.query;
    const queryYear = parseInt(year) || new Date().getFullYear();
    
    const token = await getToken(deviceId);
    if (!token) {
      return res.status(401).json({ success: false, error: 'Authentication failed' });
    }
    
    const data = await getYearData(deviceId, queryYear, token);
    
    if (!data) {
      return res.json({ 
        success: false, 
        message: 'Không có dữ liệu cho năm này',
        year: queryYear
      });
    }
    
    const convertArray = (arr) => arr ? arr.map(v => v / 10) : [];
    
    const pvMonthly = convertArray(data.pv?.tableValueInfo);
    const gridMonthly = convertArray(data.grid?.tableValueInfo);
    const loadMonthly = convertArray(data.homeload?.tableValueInfo);
    
    res.json({
      success: true,
      year: queryYear,
      data: {
        pv: pvMonthly,
        grid: gridMonthly,
        load: loadMonthly,
        essential: convertArray(data.essentialLoad?.tableValueInfo),
        battery: convertArray(data.bat?.tableValueInfo)
      },
      totals: {
        pvTotal: pvMonthly.reduce((a, b) => a + b, 0),
        gridTotal: gridMonthly.reduce((a, b) => a + b, 0),
        loadTotal: loadMonthly.reduce((a, b) => a + b, 0)
      }
    });
  } catch (error) {
    console.error('Error getting yearly stats:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: Date.now(),
    mqttConnections: mqttClients.size,
    devicesMonitored: deviceData.size
  });
});

// Serve frontend
app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ============ Socket.IO ============

io.on('connection', (socket) => {
  console.log('👤 Client connected:', socket.id);
  
  socket.on('subscribe', async (deviceId) => {
    console.log(`📡 Client ${socket.id} subscribing to device ${deviceId}`);
    
    const token = await getToken(deviceId);
    if (token) {
      const deviceInfo = await getDeviceInfo(deviceId, token);
      if (deviceInfo) {
        const deviceSN = deviceInfo.deviceId || deviceId;
        socket.join(`device_${deviceSN}`);
        connectMQTT(deviceSN, deviceId);
        
        const currentData = deviceData.get(deviceSN);
        if (currentData) {
          socket.emit('deviceData', { deviceSN, data: currentData });
        }
        
        socket.emit('subscribed', { deviceSN, deviceInfo });
      } else {
        socket.emit('error', { message: 'Device not found' });
      }
    } else {
      socket.emit('error', { message: 'Authentication failed' });
    }
  });
  
  socket.on('disconnect', () => {
    console.log('👤 Client disconnected:', socket.id);
  });
});

// ============ Start Server ============

server.listen(PORT, '0.0.0.0', () => {
  console.log(`
  ╔═══════════════════════════════════════════════════════════╗
  ║     LumenTree Solar Pro - Dashboard Server                ║
  ╠═══════════════════════════════════════════════════════════╣
  ║  🌐 Server: http://localhost:${PORT}                        ║
  ║  📡 MQTT Broker: ${MQTT_BROKER}:${MQTT_PORT}                   ║
  ║  🔌 API: ${API_BASE_URL}                ║
  ╚═══════════════════════════════════════════════════════════╝
  `);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Shutting down...');
  mqttClients.forEach((client, key) => {
    if (client.requestInterval) {
      clearInterval(client.requestInterval);
    }
    if (client.end) {
      client.end();
    }
  });
  server.close(() => {
    process.exit(0);
  });
});
