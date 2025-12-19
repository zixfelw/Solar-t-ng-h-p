/**
 * LumenTree Solar Pro - Backend Server
 * Combines Dashboard + Home Assistant Integration features
 * Real-time MQTT + HTTP API for Lumentree Inverters
 * 
 * DEMO MODE: Uses simulated data when API is unreachable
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

// Demo mode flag - auto-enabled when API is unreachable
let DEMO_MODE = false;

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

// ============ DEMO DATA GENERATOR ============

function generateDemoRealtimeData(deviceId) {
  const hour = new Date().getHours();
  const isDay = hour >= 6 && hour <= 18;
  const sunFactor = isDay ? Math.sin((hour - 6) * Math.PI / 12) : 0;
  
  const pvPower = Math.round(isDay ? 3500 * sunFactor * (0.8 + Math.random() * 0.4) : 0);
  const loadPower = Math.round(800 + Math.random() * 1200);
  const homeLoadPower = Math.round(500 + Math.random() * 800);
  const batterySOC = Math.round(30 + Math.random() * 60);
  
  let batteryPower = 0;
  let gridPower = 0;
  
  const totalLoad = loadPower + homeLoadPower;
  const surplus = pvPower - totalLoad;
  
  if (surplus > 0) {
    // Excess solar - charge battery or export
    if (batterySOC < 95) {
      batteryPower = Math.min(surplus, 2000); // Charging (positive)
      gridPower = surplus - batteryPower; // Export (negative)
      if (gridPower > 0) gridPower = -gridPower;
    } else {
      gridPower = -surplus; // Export all
    }
  } else {
    // Need more power - discharge battery or import
    const deficit = -surplus;
    if (batterySOC > 20) {
      batteryPower = -Math.min(deficit, 2000); // Discharging (negative)
      gridPower = Math.max(0, deficit + batteryPower); // Import remaining
    } else {
      gridPower = deficit; // Import all
    }
  }
  
  return {
    online: true,
    lastUpdate: Date.now(),
    deviceStatus: 1,
    faultCode: 0,
    warningCode: 0,
    
    // PV
    pv1Voltage: isDay ? 320 + Math.random() * 80 : 0,
    pv1Current: isDay ? pvPower / 2 / 350 : 0,
    pv1Power: Math.round(pvPower / 2),
    pv2Voltage: isDay ? 310 + Math.random() * 90 : 0,
    pv2Current: isDay ? pvPower / 2 / 340 : 0,
    pv2Power: Math.round(pvPower / 2),
    pvPower: pvPower,
    
    // Battery
    batteryVoltage: 48 + batterySOC * 0.06,
    batteryCurrent: batteryPower / 52,
    batteryPower: batteryPower,
    batterySOC: batterySOC,
    batteryStatus: batteryPower > 0 ? 1 : (batteryPower < 0 ? 2 : 0),
    batteryType: 1,
    batteryTemp: 25 + Math.random() * 10,
    
    // Grid
    gridVoltage: 220 + Math.random() * 10,
    gridFrequency: 50 + (Math.random() - 0.5) * 0.2,
    gridPower: Math.round(gridPower),
    gridStatus: 1,
    
    // AC Output
    acOutputVoltage: 220 + Math.random() * 5,
    acOutputFrequency: 50,
    acOutputPower: totalLoad,
    acOutputApparentPower: Math.round(totalLoad * 1.1),
    
    // Load
    loadPower: loadPower,
    homeLoadPower: homeLoadPower,
    totalLoadPower: totalLoad,
    
    // Temperature
    inverterTemp: 35 + Math.random() * 15,
    dcTransformerTemp: 40 + Math.random() * 10,
    
    // Daily totals
    pvEnergyToday: 8 + Math.random() * 12,
    pvEnergyTotal: 15000 + Math.random() * 5000,
    batteryChargeToday: 3 + Math.random() * 5,
    batteryDischargeToday: 2 + Math.random() * 4,
    gridInToday: 1 + Math.random() * 3,
    gridOutToday: 2 + Math.random() * 4,
    loadToday: 10 + Math.random() * 8,
    
    // Device info
    deviceType: 'Hybrid 5kW',
    controllerVersion: '2.1.5',
    masterSlaveStatus: 0,
    upsMode: false
  };
}

function generateDemoDailyData(date) {
  const hourlyData = {
    pv: [],
    battery: [],
    grid: [],
    load: [],
    essential: []
  };
  
  for (let h = 0; h < 24; h++) {
    const isDay = h >= 6 && h <= 18;
    const sunFactor = isDay ? Math.sin((h - 6) * Math.PI / 12) : 0;
    
    hourlyData.pv.push(isDay ? (0.8 + Math.random() * 0.5) * sunFactor : 0);
    hourlyData.battery.push((Math.random() - 0.5) * 0.3);
    hourlyData.grid.push(0.1 + Math.random() * 0.2);
    hourlyData.load.push(0.3 + Math.random() * 0.4);
    hourlyData.essential.push(0.1 + Math.random() * 0.2);
  }
  
  const pvTotal = hourlyData.pv.reduce((a, b) => a + b, 0);
  const gridTotal = hourlyData.grid.reduce((a, b) => a + b, 0);
  const loadTotal = hourlyData.load.reduce((a, b) => a + b, 0);
  const essentialTotal = hourlyData.essential.reduce((a, b) => a + b, 0);
  
  return {
    success: true,
    date: date,
    summary: {
      pvGeneration: pvTotal,
      batteryCharge: 3 + Math.random() * 4,
      batteryDischarge: 2 + Math.random() * 3,
      gridIn: gridTotal,
      homeLoad: loadTotal,
      essentialLoad: essentialTotal,
      totalLoad: loadTotal + essentialTotal,
      selfConsumption: ((pvTotal - gridTotal) / pvTotal * 100).toFixed(1)
    },
    charts: hourlyData,
    rawSeries: hourlyData
  };
}

function generateDemoMonthlyData(year, month) {
  const daysInMonth = new Date(year, month, 0).getDate();
  const data = {
    pv: [],
    grid: [],
    load: [],
    essential: [],
    battery: []
  };
  
  for (let d = 0; d < daysInMonth; d++) {
    data.pv.push(8 + Math.random() * 12);
    data.grid.push(1 + Math.random() * 3);
    data.load.push(10 + Math.random() * 8);
    data.essential.push(3 + Math.random() * 4);
    data.battery.push(2 + Math.random() * 3);
  }
  
  return { success: true, year, month, data };
}

function generateDemoYearlyData(year) {
  const data = {
    pv: [],
    grid: [],
    load: [],
    essential: [],
    battery: []
  };
  
  for (let m = 0; m < 12; m++) {
    const seasonFactor = 1 + 0.3 * Math.sin((m - 3) * Math.PI / 6);
    data.pv.push(Math.round(250 * seasonFactor + Math.random() * 50));
    data.grid.push(Math.round(30 + Math.random() * 20));
    data.load.push(Math.round(280 + Math.random() * 60));
    data.essential.push(Math.round(80 + Math.random() * 30));
    data.battery.push(Math.round(60 + Math.random() * 30));
  }
  
  return {
    success: true,
    year,
    data,
    totals: {
      pvTotal: data.pv.reduce((a, b) => a + b, 0),
      gridTotal: data.grid.reduce((a, b) => a + b, 0),
      loadTotal: data.load.reduce((a, b) => a + b, 0)
    }
  };
}

// ============ API Functions ============

// Get server time
async function getServerTime() {
  try {
    const response = await axios.get(`${API_BASE_URL}/getServerTime`, {
      headers: getDefaultHeaders(),
      timeout: 5000
    });
    DEMO_MODE = false;
    return response.data?.data?.serverTime;
  } catch (error) {
    console.error('Error getting server time:', error.message);
    DEMO_MODE = true;
    console.log('⚠️ Switching to DEMO MODE - API unreachable');
    return null;
  }
}

// Get authentication token
async function getToken(deviceId) {
  if (DEMO_MODE) return 'DEMO_TOKEN';
  
  const cacheKey = `token_${deviceId}`;
  const cachedToken = cache.get(cacheKey);
  if (cachedToken) return cachedToken;

  try {
    const serverTime = await getServerTime();
    if (!serverTime) {
      return 'DEMO_TOKEN';
    }

    const response = await axios.post(`${API_BASE_URL}/shareDevices`, 
      `deviceIds=${deviceId}&serverTime=${serverTime}`,
      {
        headers: {
          ...getDefaultHeaders(),
          'Content-Type': 'application/x-www-form-urlencoded',
          'source': '2'
        },
        timeout: 5000
      }
    );

    const token = response.data?.data?.token;
    if (token) {
      cache.set(cacheKey, token, 600);
    }
    return token || 'DEMO_TOKEN';
  } catch (error) {
    console.error('Error getting token:', error.message);
    DEMO_MODE = true;
    return 'DEMO_TOKEN';
  }
}

// Get device info
async function getDeviceInfo(deviceId, token) {
  if (DEMO_MODE || token === 'DEMO_TOKEN') {
    return {
      deviceId: deviceId,
      deviceName: `LumenTree Inverter (${deviceId})`,
      deviceType: 'Hybrid 5kW',
      controllerVersion: '2.1.5',
      onlineStatus: 1,
      demoMode: true
    };
  }
  
  try {
    const response = await axios.post(`${API_BASE_URL}/getDevice`,
      `snName=${deviceId}&onlineStatus=1`,
      {
        headers: {
          ...getDefaultHeaders(),
          'Content-Type': 'application/x-www-form-urlencoded',
          'Authorization': token
        },
        timeout: 5000
      }
    );
    return response.data?.data?.devices?.[0] || null;
  } catch (error) {
    console.error('Error getting device info:', error.message);
    DEMO_MODE = true;
    return {
      deviceId: deviceId,
      deviceName: `LumenTree Inverter (${deviceId})`,
      deviceType: 'Hybrid 5kW',
      controllerVersion: '2.1.5',
      onlineStatus: 1,
      demoMode: true
    };
  }
}

// Get PV day data
async function getPVDayData(deviceId, queryDate, token) {
  if (DEMO_MODE) return null;
  
  try {
    const response = await axios.get(`${API_BASE_URL}/getPVDayData`, {
      params: { deviceId, queryDate },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 5000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting PV data:', error.message);
    return null;
  }
}

// Get battery day data
async function getBatDayData(deviceId, queryDate, token) {
  if (DEMO_MODE) return null;
  
  try {
    const response = await axios.get(`${API_BASE_URL}/getBatDayData`, {
      params: { deviceId, queryDate },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 5000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting battery data:', error.message);
    return null;
  }
}

// Get other day data (grid, load)
async function getOtherDayData(deviceId, queryDate, token) {
  if (DEMO_MODE) return null;
  
  try {
    const response = await axios.get(`${API_BASE_URL}/getOtherDayData`, {
      params: { deviceId, queryDate },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 5000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting other data:', error.message);
    return null;
  }
}

// Get year data
async function getYearData(deviceId, year, token) {
  if (DEMO_MODE) return null;
  
  try {
    const response = await axios.get(`${API_BASE_URL}/getYearData`, {
      params: { deviceId, year },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 5000
    });
    return response.data?.data;
  } catch (error) {
    console.error('Error getting year data:', error.message);
    return null;
  }
}

// Get month data
async function getMonthData(deviceId, year, month, token) {
  if (DEMO_MODE) return null;
  
  try {
    const response = await axios.get(`${API_BASE_URL}/getMonthData`, {
      params: { deviceId, year, month },
      headers: {
        ...getDefaultHeaders(),
        'Authorization': token
      },
      timeout: 5000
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

// Start demo data simulation
function startDemoSimulation(deviceSN) {
  console.log(`🎮 Starting DEMO simulation for ${deviceSN}`);
  
  const simulateData = () => {
    const data = generateDemoRealtimeData(deviceSN);
    deviceData.set(deviceSN, data);
    io.to(`device_${deviceSN}`).emit('deviceData', {
      deviceSN,
      data,
      demoMode: true
    });
  };
  
  // Initial data
  simulateData();
  
  // Update every 3 seconds
  const interval = setInterval(simulateData, 3000);
  
  return { interval, pubTopic: null };
}

// Connect to MQTT for a device
function connectMQTT(deviceSN, deviceId) {
  const clientKey = deviceSN;
  
  if (mqttClients.has(clientKey)) {
    return mqttClients.get(clientKey);
  }
  
  // If in demo mode, start simulation instead
  if (DEMO_MODE) {
    const demoClient = startDemoSimulation(deviceSN);
    mqttClients.set(clientKey, demoClient);
    return demoClient;
  }
  
  const clientId = `lumentree-pro-${deviceId}-${Date.now()}`;
  const subTopic = `le/ess/${deviceSN}/notify`;
  const pubTopic = `le/ess/${deviceSN}/set`;
  
  console.log(`Connecting MQTT for device ${deviceSN}...`);
  
  const client = mqtt.connect(MQTT_BROKER, {
    port: MQTT_PORT,
    username: MQTT_USERNAME,
    password: MQTT_PASSWORD,
    clientId: clientId,
    keepalive: 60,
    reconnectPeriod: 5000,
    connectTimeout: 10000
  });
  
  client.on('connect', () => {
    console.log(`MQTT connected for ${deviceSN}`);
    client.subscribe(subTopic, { qos: 0 }, (err) => {
      if (err) {
        console.error(`Subscribe error for ${deviceSN}:`, err);
      } else {
        console.log(`Subscribed to ${subTopic}`);
        const readCmd = generateModbusReadCommand(1, 3, 0, 95);
        client.publish(pubTopic, Buffer.from(readCmd, 'hex'));
      }
    });
  });
  
  client.on('message', (topic, message) => {
    const hexData = message.toString('hex');
    const parsed = parseModbusResponse(hexData);
    
    if (parsed) {
      deviceData.set(deviceSN, parsed);
      io.to(`device_${deviceSN}`).emit('deviceData', {
        deviceSN,
        data: parsed
      });
    }
  });
  
  client.on('error', (err) => {
    console.error(`MQTT error for ${deviceSN}:`, err.message);
    // Switch to demo mode on MQTT error
    if (!DEMO_MODE) {
      DEMO_MODE = true;
      console.log('⚠️ MQTT failed, switching to DEMO MODE');
      const demoClient = startDemoSimulation(deviceSN);
      mqttClients.set(clientKey, demoClient);
    }
  });
  
  client.on('close', () => {
    console.log(`MQTT disconnected for ${deviceSN}`);
    mqttClients.delete(clientKey);
  });
  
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
    const token = await getToken(deviceId);
    
    if (!token) {
      return res.status(401).json({ error: 'Authentication failed' });
    }
    
    const deviceInfo = await getDeviceInfo(deviceId, token);
    
    if (!deviceInfo) {
      return res.status(404).json({ error: 'Device not found' });
    }
    
    const deviceSN = deviceInfo.deviceId || deviceId;
    connectMQTT(deviceSN, deviceId);
    
    res.json({
      success: true,
      device: deviceInfo,
      realtimeData: deviceData.get(deviceSN) || null,
      demoMode: DEMO_MODE
    });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get real-time data
app.get('/api/device/:deviceId/realtime', (req, res) => {
  const { deviceId } = req.params;
  const data = deviceData.get(deviceId);
  
  if (data) {
    res.json({ success: true, data, demoMode: DEMO_MODE });
  } else {
    res.json({ success: false, message: 'No data available' });
  }
});

// Get daily statistics
app.get('/api/device/:deviceId/daily', async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { date } = req.query;
    const queryDate = date || new Date().toISOString().split('T')[0];
    
    // Return demo data if in demo mode
    if (DEMO_MODE) {
      return res.json(generateDemoDailyData(queryDate));
    }
    
    const token = await getToken(deviceId);
    if (!token || token === 'DEMO_TOKEN') {
      return res.json(generateDemoDailyData(queryDate));
    }
    
    const [pvData, batData, otherData] = await Promise.all([
      getPVDayData(deviceId, queryDate, token),
      getBatDayData(deviceId, queryDate, token),
      getOtherDayData(deviceId, queryDate, token)
    ]);
    
    // If all API calls failed, return demo data
    if (!pvData && !batData && !otherData) {
      return res.json(generateDemoDailyData(queryDate));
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
    res.json(generateDemoDailyData(req.query.date || new Date().toISOString().split('T')[0]));
  }
});

// Get monthly statistics
app.get('/api/device/:deviceId/monthly', async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { year, month } = req.query;
    const queryYear = parseInt(year) || new Date().getFullYear();
    const queryMonth = parseInt(month) || new Date().getMonth() + 1;
    
    if (DEMO_MODE) {
      return res.json(generateDemoMonthlyData(queryYear, queryMonth));
    }
    
    const token = await getToken(deviceId);
    if (!token || token === 'DEMO_TOKEN') {
      return res.json(generateDemoMonthlyData(queryYear, queryMonth));
    }
    
    const data = await getMonthData(deviceId, queryYear, queryMonth, token);
    
    if (!data) {
      return res.json(generateDemoMonthlyData(queryYear, queryMonth));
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
    const queryYear = parseInt(req.query.year) || new Date().getFullYear();
    const queryMonth = parseInt(req.query.month) || new Date().getMonth() + 1;
    res.json(generateDemoMonthlyData(queryYear, queryMonth));
  }
});

// Get yearly statistics
app.get('/api/device/:deviceId/yearly', async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { year } = req.query;
    const queryYear = parseInt(year) || new Date().getFullYear();
    
    if (DEMO_MODE) {
      return res.json(generateDemoYearlyData(queryYear));
    }
    
    const token = await getToken(deviceId);
    if (!token || token === 'DEMO_TOKEN') {
      return res.json(generateDemoYearlyData(queryYear));
    }
    
    const data = await getYearData(deviceId, queryYear, token);
    
    if (!data) {
      return res.json(generateDemoYearlyData(queryYear));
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
    const queryYear = parseInt(req.query.year) || new Date().getFullYear();
    res.json(generateDemoYearlyData(queryYear));
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: Date.now(),
    mqttConnections: mqttClients.size,
    devicesMonitored: deviceData.size,
    demoMode: DEMO_MODE
  });
});

// Serve frontend - Express 5 compatible catch-all route
app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ============ Socket.IO ============

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  
  socket.on('subscribe', async (deviceId) => {
    console.log(`Client ${socket.id} subscribing to device ${deviceId}`);
    
    const token = await getToken(deviceId);
    if (token) {
      const deviceInfo = await getDeviceInfo(deviceId, token);
      if (deviceInfo) {
        const deviceSN = deviceInfo.deviceId || deviceId;
        socket.join(`device_${deviceSN}`);
        connectMQTT(deviceSN, deviceId);
        
        const currentData = deviceData.get(deviceSN);
        if (currentData) {
          socket.emit('deviceData', { deviceSN, data: currentData, demoMode: DEMO_MODE });
        }
        
        socket.emit('subscribed', { deviceSN, deviceInfo, demoMode: DEMO_MODE });
      }
    }
  });
  
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
  });
});

// ============ Start Server ============

server.listen(PORT, '0.0.0.0', () => {
  console.log(`
  ╔═══════════════════════════════════════════════════════════╗
  ║     LumenTree Solar Pro - Dashboard Server                ║
  ╠═══════════════════════════════════════════════════════════╣
  ║  Server running on port ${PORT}                             ║
  ║  MQTT Broker: ${MQTT_BROKER}:${MQTT_PORT}                      ║
  ║  API Base: ${API_BASE_URL}             ║
  ║                                                           ║
  ║  🎮 DEMO MODE available when API unreachable              ║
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
    if (client.interval) {
      clearInterval(client.interval);
    }
    if (client.end) {
      client.end();
    }
  });
  server.close(() => {
    process.exit(0);
  });
});
