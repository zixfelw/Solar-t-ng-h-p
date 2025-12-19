# LumenTree Solar Pro Dashboard

<div align="center">

![Version](https://img.shields.io/badge/version-1.0.0-blue.svg)
![Node.js](https://img.shields.io/badge/Node.js-18+-green.svg)
![License](https://img.shields.io/badge/license-MIT-green.svg)
![MQTT](https://img.shields.io/badge/MQTT-Real--time-orange.svg)

**Professional Solar Energy Monitoring Dashboard for Lumentree Inverters**

Real-time MQTT data streaming + HTTP API for comprehensive energy analytics

</div>

---

## Features

### Real-time Monitoring (MQTT)
- **PV Power**: Solar panel voltage, current, and power for PV1/PV2
- **Battery**: Power, voltage, current, SOC%, charge/discharge status
- **Grid**: Import/export power, voltage, frequency
- **Load**: Consumption monitoring (Home + Essential loads)
- **AC Output**: Inverter output voltage, frequency, power
- **Device Status**: Temperature, online status, fault codes

### Historical Statistics (HTTP API)
- **Daily**: 5-minute resolution power data, hourly aggregation
- **Monthly**: Daily energy totals for each category
- **Yearly**: Monthly energy summaries with totals
- **Cost Savings**: Calculate savings based on self-consumption

### Modern UI/UX
- **Responsive Design**: Desktop and mobile optimized
- **Dark/Light Mode**: Automatic system preference detection
- **Energy Flow Visualization**: Animated SVG showing real-time power flow
- **Interactive Charts**: Chart.js with zoom, pan, and tooltips
- **Real-time Updates**: WebSocket-based live data streaming

---

## Quick Start

### Prerequisites
- Node.js 18+ 
- npm or yarn
- Lumentree Inverter Device ID

### Installation

```bash
# Clone the repository
git clone https://github.com/lumentree-solar/lumentree-solar-pro.git
cd lumentree-solar-pro

# Install dependencies
npm install

# Start the server
npm start

# Access the dashboard
# Open http://localhost:3000?deviceId=YOUR_DEVICE_ID
```

### Environment Variables

Create a `.env` file (optional):

```env
PORT=3000
```

---

## API Endpoints

### Device Information
```
GET /api/device/:deviceId
```
Returns device info and starts MQTT monitoring.

### Real-time Data
```
GET /api/device/:deviceId/realtime
```
Returns current device readings.

### Daily Statistics
```
GET /api/device/:deviceId/daily?date=YYYY-MM-DD
```
Returns daily energy data with hourly breakdowns.

### Monthly Statistics
```
GET /api/device/:deviceId/monthly?year=YYYY&month=MM
```
Returns monthly energy data with daily breakdowns.

### Yearly Statistics
```
GET /api/device/:deviceId/yearly?year=YYYY
```
Returns yearly energy data with monthly breakdowns.

### Health Check
```
GET /api/health
```
Returns server status and active connections.

---

## WebSocket Events

### Client -> Server
- `subscribe(deviceId)`: Subscribe to device updates

### Server -> Client
- `subscribed(data)`: Confirmation with device info
- `deviceData(data)`: Real-time device readings

---

## Architecture

```
lumentree-solar-pro/
├── server.js           # Express + Socket.IO + MQTT server
├── public/
│   ├── index.html      # Dashboard UI
│   ├── js/
│   │   └── app.js      # Frontend JavaScript
│   └── css/
│       └── style.css   # Custom styles
├── package.json
└── README.md
```

### Technology Stack

| Component | Technology |
|-----------|------------|
| Backend | Node.js, Express |
| Real-time | Socket.IO, MQTT |
| HTTP Client | Axios |
| Frontend | HTML5, Tailwind CSS |
| Charts | Chart.js |
| Caching | node-cache |

---

## MQTT Protocol

### Connection
- **Broker**: `lesvr.suntcn.com:1886`
- **Protocol**: MQTT v3.1.1

### Topics
- **Subscribe**: `le/ess/{deviceSN}/notify`
- **Publish**: `le/ess/{deviceSN}/set`

### Data Format
Modbus RTU over MQTT with CRC16 checksum.

---

## API Reference

### Lumentree Cloud API
- **Base URL**: `http://lesvr.suntcn.com/lesvr`
- **Authentication**: Token-based (auto-refresh)

### Endpoints Used
| Endpoint | Purpose |
|----------|---------|
| `/getServerTime` | Get server timestamp |
| `/shareDevices` | Get authentication token |
| `/getDevice` | Get device information |
| `/getPVDayData` | Get PV generation data |
| `/getBatDayData` | Get battery data |
| `/getOtherDayData` | Get grid/load data |
| `/getYearData` | Get yearly statistics |
| `/getMonthData` | Get monthly statistics |

---

## Deployment

### Railway
1. Connect GitHub repository
2. Railway auto-detects Node.js
3. Set environment variables
4. Deploy

### Docker
```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 3000
CMD ["npm", "start"]
```

---

## Contributing

1. Fork the repository
2. Create feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

---

## Credits

This project combines features from:
- [LightEarth Web Pro Dashboard](https://github.com/zixfel/lumentree-dashboard-main) - .NET-based dashboard
- [LumentreeHA](https://github.com/ngoviet/lumentreeHA) - Home Assistant integration

---

## License

MIT License - see [LICENSE](LICENSE) file for details.

---

<div align="center">

**Built with ❤️ for Solar Energy Enthusiasts**

</div>
