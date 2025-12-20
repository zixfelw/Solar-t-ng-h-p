/**
 * LumenTree Solar Pro - Frontend Application
 * Real-time Solar Energy Monitoring Dashboard
 * REAL DATA ONLY - No Demo Mode
 */

// Global state
let socket = null;
let currentDeviceId = null;
let currentDeviceSN = null;
let dailyChart = null;
let monthlyChart = null;
let yearlyChart = null;
let hasReceivedRealtimeData = false;
let connectionCheckInterval = null;

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  initializeDarkMode();
  initializeDateInputs();
  
  // Check for device ID in URL
  const urlParams = new URLSearchParams(window.location.search);
  const deviceId = urlParams.get('deviceId') || urlParams.get('device');
  
  if (deviceId) {
    document.getElementById('deviceIdInput').value = deviceId;
    document.getElementById('welcomeDeviceInput').value = deviceId;
    connectDevice();
  }
  
  // Socket.IO connection
  socket = io();
  
  socket.on('connect', () => {
    console.log('Socket connected');
    if (currentDeviceId) {
      socket.emit('subscribe', currentDeviceId);
    }
  });
  
  socket.on('subscribed', (data) => {
    console.log('Subscribed to device:', data);
    currentDeviceSN = data.deviceSN;
    updateDeviceInfo(data.deviceInfo);
  });
  
  socket.on('deviceData', (data) => {
    console.log('Received device data:', data);
    hasReceivedRealtimeData = true;
    hideNoDataMessage();
    updateRealtimeData(data.data);
  });
  
  socket.on('mqttError', (data) => {
    console.error('MQTT Error:', data);
    // Don't show red error - MQTT is optional, HTTP API still works
    updateStatus('HTTP API (MQTT unavailable)', 'yellow');
  });
  
  socket.on('mqttStatus', (data) => {
    if (data.connected) {
      updateStatus('Real-time MQTT', 'green');
      hideNoDataMessage();
    } else {
      // MQTT unavailable but HTTP API works
      updateStatus('HTTP API only', 'yellow');
      showNoDataMessage(data.error || 'MQTT không khả dụng. Dữ liệu thống kê vẫn hoạt động.');
    }
  });
  
  socket.on('error', (data) => {
    console.error('Socket Error:', data);
    updateStatus('Lỗi: ' + data.message, 'red');
  });
  
  socket.on('disconnect', () => {
    console.log('Socket disconnected');
    updateStatus('Mất kết nối', 'red');
  });
});

// Dark mode
function initializeDarkMode() {
  if (localStorage.theme === 'dark' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark');
  }
}

function toggleDarkMode() {
  document.documentElement.classList.toggle('dark');
  localStorage.theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  
  // Update charts
  if (dailyChart) dailyChart.update();
  if (monthlyChart) monthlyChart.update();
  if (yearlyChart) yearlyChart.update();
}

// Date inputs
function initializeDateInputs() {
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('chartDate').value = today;
  document.getElementById('chartDate').addEventListener('change', loadDailyData);
  
  // Month selector
  const monthSelect = document.getElementById('chartMonth');
  const currentMonth = new Date().getMonth();
  const months = ['Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
                  'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'];
  months.forEach((m, i) => {
    const opt = document.createElement('option');
    opt.value = i + 1;
    opt.textContent = m;
    if (i === currentMonth) opt.selected = true;
    monthSelect.appendChild(opt);
  });
  monthSelect.addEventListener('change', loadMonthlyData);
  
  // Year selector
  const yearSelect = document.getElementById('chartYear');
  const currentYear = new Date().getFullYear();
  for (let y = currentYear; y >= currentYear - 5; y--) {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = `Năm ${y}`;
    yearSelect.appendChild(opt);
  }
  yearSelect.addEventListener('change', loadYearlyData);
}

// Connect to device
function connectDevice() {
  const deviceId = document.getElementById('deviceIdInput').value.trim();
  if (!deviceId) {
    alert('Vui lòng nhập Device ID');
    return;
  }
  
  currentDeviceId = deviceId;
  hasReceivedRealtimeData = false;
  updateStatus('Đang kết nối...', 'yellow');
  showNoDataMessage('Đang kết nối đến server Lumentree...');
  
  // Update URL
  window.history.replaceState({}, '', `?deviceId=${deviceId}`);
  
  // Fetch device info via API
  fetch(`/api/device/${deviceId}`)
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        showDashboard();
        updateDeviceInfo(data.device);
        showWaitingState();
        
        if (data.realtimeData) {
          hasReceivedRealtimeData = true;
          hideNoDataMessage();
          updateRealtimeData(data.realtimeData);
        } else {
          showNoDataMessage('Đã kết nối! Đang chờ dữ liệu real-time từ MQTT...');
        }
        
        // Subscribe via socket
        socket.emit('subscribe', deviceId);
        
        // Load chart data
        loadDailyData();
        loadMonthlyData();
        loadYearlyData();
        
        updateStatus('Đang theo dõi', 'green');
        
        // Check if we receive data within 30 seconds
        if (connectionCheckInterval) {
          clearInterval(connectionCheckInterval);
        }
        
        let checkCount = 0;
        connectionCheckInterval = setInterval(() => {
          checkCount++;
          if (hasReceivedRealtimeData) {
            clearInterval(connectionCheckInterval);
            hideNoDataMessage();
          } else if (checkCount >= 6) { // After 30 seconds (6 x 5s)
            clearInterval(connectionCheckInterval);
            showNoDataMessage('Không nhận được dữ liệu real-time. Kiểm tra kết nối mạng hoặc Device ID.');
            updateStatus('Chờ dữ liệu', 'yellow');
          }
        }, 5000);
        
      } else {
        hideNoDataMessage();
        updateStatus('Lỗi kết nối', 'red');
        showErrorMessage(data.error || 'Không thể kết nối đến thiết bị. Kiểm tra Device ID và kết nối mạng.');
      }
    })
    .catch(err => {
      console.error('Connection error:', err);
      hideNoDataMessage();
      updateStatus('Lỗi kết nối', 'red');
      showErrorMessage('Lỗi kết nối: ' + err.message + '. Kiểm tra server đang chạy.');
    });
}

function connectFromWelcome() {
  const deviceId = document.getElementById('welcomeDeviceInput').value.trim();
  document.getElementById('deviceIdInput').value = deviceId;
  connectDevice();
}

// Show dashboard
function showDashboard() {
  document.getElementById('welcomeScreen').classList.add('hidden');
  document.getElementById('dashboard').classList.remove('hidden');
}

// Update status
function updateStatus(text, color) {
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');
  
  statusText.textContent = text;
  
  statusDot.classList.remove('bg-gray-400', 'bg-green-500', 'bg-yellow-500', 'bg-red-500', 'status-online');
  
  switch(color) {
    case 'green':
      statusDot.classList.add('bg-green-500', 'status-online');
      break;
    case 'yellow':
      statusDot.classList.add('bg-yellow-500');
      break;
    case 'red':
      statusDot.classList.add('bg-red-500');
      break;
    default:
      statusDot.classList.add('bg-gray-400');
  }
}

// Update device info
function updateDeviceInfo(info) {
  if (!info) return;
  
  document.getElementById('deviceName').textContent = info.deviceName || info.deviceId || '-';
  document.getElementById('deviceId').textContent = `Device ID: ${info.deviceId || currentDeviceId}`;
  document.getElementById('deviceType').textContent = info.deviceType || '-';
  document.getElementById('firmwareVersion').textContent = info.controllerVersion || '-';
}

// Show no data message
function showNoDataMessage(message = 'Chưa có dữ liệu real-time. Đang chờ kết nối MQTT...') {
  let noDataDiv = document.getElementById('noDataMessage');
  if (!noDataDiv) {
    noDataDiv = document.createElement('div');
    noDataDiv.id = 'noDataMessage';
    noDataDiv.className = 'fixed top-20 left-1/2 transform -translate-x-1/2 bg-yellow-100 dark:bg-yellow-900 border border-yellow-400 dark:border-yellow-600 text-yellow-800 dark:text-yellow-200 px-6 py-3 rounded-xl shadow-lg z-50 flex items-center gap-3';
    noDataDiv.innerHTML = `
      <svg class="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
      </svg>
      <span id="noDataText">${message}</span>
    `;
    document.body.appendChild(noDataDiv);
  } else {
    document.getElementById('noDataText').textContent = message;
    noDataDiv.classList.remove('hidden');
  }
}

function hideNoDataMessage() {
  const noDataDiv = document.getElementById('noDataMessage');
  if (noDataDiv) {
    noDataDiv.classList.add('hidden');
  }
}

// Show error message
function showErrorMessage(message) {
  let errorDiv = document.getElementById('errorMessage');
  if (!errorDiv) {
    errorDiv = document.createElement('div');
    errorDiv.id = 'errorMessage';
    errorDiv.className = 'fixed top-20 left-1/2 transform -translate-x-1/2 bg-red-100 dark:bg-red-900 border border-red-400 dark:border-red-600 text-red-800 dark:text-red-200 px-6 py-3 rounded-xl shadow-lg z-50 flex items-center gap-3';
    document.body.appendChild(errorDiv);
  }
  errorDiv.innerHTML = `
    <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
      <path fill-rule="evenodd" d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12zM12 8.25a.75.75 0 01.75.75v3.75a.75.75 0 01-1.5 0V9a.75.75 0 01.75-.75zm0 8.25a.75.75 0 100-1.5.75.75 0 000 1.5z" clip-rule="evenodd"/>
    </svg>
    <span>${message}</span>
    <button onclick="this.parentElement.remove()" class="ml-2 text-red-600 dark:text-red-300 hover:text-red-800">&times;</button>
  `;
  errorDiv.classList.remove('hidden');
  
  // Auto hide after 10 seconds
  setTimeout(() => {
    if (errorDiv) errorDiv.remove();
  }, 10000);
}

function hideErrorMessage() {
  const errorDiv = document.getElementById('errorMessage');
  if (errorDiv) {
    errorDiv.remove();
  }
}

// Reset display values to show waiting state
function showWaitingState() {
  // Set all values to waiting indicator
  document.getElementById('pvPowerValue').textContent = '-- W';
  document.getElementById('pvVoltageValue').textContent = 'Đang chờ dữ liệu...';
  document.getElementById('batteryPowerValue').textContent = '-- W';
  document.getElementById('batterySOCValue').textContent = '--%';
  document.getElementById('gridPowerValue').textContent = '-- W';
  document.getElementById('gridVoltageValue').textContent = 'Đang chờ dữ liệu...';
  document.getElementById('acPowerValue').textContent = '-- W';
  document.getElementById('acVoltageValue').textContent = 'Đang chờ dữ liệu...';
  document.getElementById('loadPowerValue').textContent = '-- W';
  document.getElementById('loadDetailValue').textContent = 'Đang chờ dữ liệu...';
  document.getElementById('inverterTemp').textContent = '--°C';
  document.getElementById('lastUpdate').textContent = 'Chưa có';
  document.getElementById('pvTodayValue').textContent = '-- kWh';
  document.getElementById('batteryTodayValue').textContent = '-- / -- kWh';
  document.getElementById('gridTodayValue').textContent = '-- kWh';
  document.getElementById('loadTodayValue').textContent = '-- kWh';
}

// Update real-time data
function updateRealtimeData(data) {
  if (!data) {
    showWaitingState();
    return;
  }
  
  // Update status
  if (data.online) {
    updateStatus('Đang theo dõi', 'green');
  }
  
  // PV Power
  const pvPower = data.pvPower || 0;
  document.getElementById('pvPowerValue').textContent = formatPower(pvPower);
  document.getElementById('pvVoltageValue').textContent = `PV1: ${(data.pv1Voltage || 0).toFixed(1)}V / PV2: ${(data.pv2Voltage || 0).toFixed(1)}V`;
  
  // Battery
  const batteryPower = data.batteryPower || 0;
  const batterySOC = data.batterySOC || 0;
  document.getElementById('batteryPowerValue').textContent = formatPower(batteryPower);
  document.getElementById('batterySOCValue').textContent = `${batterySOC}%`;
  document.getElementById('batteryLevel').style.width = `${Math.min(batterySOC, 100) * 1.4}px`;
  
  // Update battery color based on SOC
  const batteryLevel = document.getElementById('batteryLevel');
  batteryLevel.classList.remove('fill-green-500', 'fill-yellow-500', 'fill-red-500');
  if (batterySOC >= 50) {
    batteryLevel.classList.add('fill-green-500');
  } else if (batterySOC >= 20) {
    batteryLevel.classList.add('fill-yellow-500');
  } else {
    batteryLevel.classList.add('fill-red-500');
  }
  
  // Grid
  const gridPower = data.gridPower || 0;
  document.getElementById('gridPowerValue').textContent = formatPower(gridPower);
  document.getElementById('gridVoltageValue').textContent = `${(data.gridVoltage || 0).toFixed(1)}V / ${(data.gridFrequency || 0).toFixed(1)}Hz`;
  
  // AC Output
  document.getElementById('acPowerValue').textContent = formatPower(data.acOutputPower || 0);
  document.getElementById('acVoltageValue').textContent = `${(data.acOutputVoltage || 0).toFixed(1)}V / ${(data.acOutputFrequency || 0).toFixed(1)}Hz`;
  
  // Load
  const loadPower = data.loadPower || 0;
  const homeLoadPower = data.homeLoadPower || 0;
  const totalLoad = data.totalLoadPower || (loadPower + homeLoadPower);
  document.getElementById('loadPowerValue').textContent = formatPower(totalLoad);
  document.getElementById('loadDetailValue').textContent = `Home: ${formatPower(homeLoadPower)} | Essential: ${formatPower(loadPower)}`;
  
  // Temperature
  document.getElementById('inverterTemp').textContent = `${data.inverterTemp || '-'}°C`;
  
  // Last update
  document.getElementById('lastUpdate').textContent = new Date().toLocaleTimeString('vi-VN');
  
  // Daily stats
  document.getElementById('pvTodayValue').textContent = `${(data.pvEnergyToday || 0).toFixed(1)} kWh`;
  document.getElementById('batteryTodayValue').textContent = `+${(data.batteryChargeToday || 0).toFixed(1)} / -${(data.batteryDischargeToday || 0).toFixed(1)} kWh`;
  document.getElementById('gridTodayValue').textContent = `${(data.gridInToday || 0).toFixed(1)} kWh`;
  document.getElementById('loadTodayValue').textContent = `${(data.loadToday || 0).toFixed(1)} kWh`;
  
  // Update flow lines
  updateFlowLines(pvPower, batteryPower, gridPower, totalLoad);
}

// Update flow line animations
function updateFlowLines(pv, battery, grid, load) {
  const pvFlow = document.getElementById('pvFlow');
  const batteryFlow = document.getElementById('batteryFlow');
  const gridFlow = document.getElementById('gridFlow');
  const loadFlow = document.getElementById('loadFlow');
  
  // PV flow - always to inverter when producing
  pvFlow.classList.toggle('paused', pv <= 0);
  
  // Battery flow - direction based on charge/discharge
  batteryFlow.classList.toggle('paused', Math.abs(battery) < 10);
  batteryFlow.classList.toggle('reverse', battery < 0); // Discharging
  
  // Grid flow
  gridFlow.classList.toggle('paused', Math.abs(grid) < 10);
  gridFlow.classList.toggle('reverse', grid < 0); // Exporting
  
  // Load flow
  loadFlow.classList.toggle('paused', load <= 0);
}

// Format power display
function formatPower(watts) {
  if (Math.abs(watts) >= 1000) {
    return `${(watts / 1000).toFixed(2)} kW`;
  }
  return `${Math.round(watts)} W`;
}

// Load daily data for charts
async function loadDailyData() {
  if (!currentDeviceId) return;
  
  const date = document.getElementById('chartDate').value;
  
  try {
    const res = await fetch(`/api/device/${currentDeviceId}/daily?date=${date}`);
    const data = await res.json();
    
    if (data.success) {
      updateDailyChart(data.charts);
      
      // Update summary cards
      document.getElementById('pvTodayValue').textContent = `${data.summary.pvGeneration.toFixed(1)} kWh`;
      document.getElementById('batteryTodayValue').textContent = `+${data.summary.batteryCharge.toFixed(1)} / -${data.summary.batteryDischarge.toFixed(1)} kWh`;
      document.getElementById('gridTodayValue').textContent = `${data.summary.gridIn.toFixed(1)} kWh`;
      document.getElementById('loadTodayValue').textContent = `${data.summary.totalLoad.toFixed(1)} kWh`;
    } else {
      console.log('No daily data:', data.message);
      // Show empty chart
      updateDailyChart({ pv: [], battery: [], grid: [], load: [], essential: [] });
    }
  } catch (err) {
    console.error('Error loading daily data:', err);
  }
}

// Load monthly data
async function loadMonthlyData() {
  if (!currentDeviceId) return;
  
  const month = document.getElementById('chartMonth').value;
  const year = new Date().getFullYear();
  
  try {
    const res = await fetch(`/api/device/${currentDeviceId}/monthly?year=${year}&month=${month}`);
    const data = await res.json();
    
    if (data.success) {
      updateMonthlyChart(data.data, data.month);
    } else {
      console.log('No monthly data:', data.message);
      updateMonthlyChart({ pv: [], grid: [], load: [] }, month);
    }
  } catch (err) {
    console.error('Error loading monthly data:', err);
  }
}

// Load yearly data
async function loadYearlyData() {
  if (!currentDeviceId) return;
  
  const year = document.getElementById('chartYear').value;
  
  try {
    const res = await fetch(`/api/device/${currentDeviceId}/yearly?year=${year}`);
    const data = await res.json();
    
    if (data.success) {
      updateYearlyChart(data.data);
    } else {
      console.log('No yearly data:', data.message);
      updateYearlyChart({ pv: [], grid: [], load: [] });
    }
  } catch (err) {
    console.error('Error loading yearly data:', err);
  }
}

// Chart configurations
function getChartColors() {
  const isDark = document.documentElement.classList.contains('dark');
  return {
    text: isDark ? '#e5e7eb' : '#374151',
    grid: isDark ? '#374151' : '#e5e7eb',
    pv: '#fbbf24',
    battery: '#22c55e',
    gridColor: '#3b82f6',
    load: '#a855f7'
  };
}

// Update daily chart
function updateDailyChart(chartData) {
  const ctx = document.getElementById('dailyChart').getContext('2d');
  const colors = getChartColors();
  
  const labels = Array.from({length: 24}, (_, i) => `${i}:00`);
  
  if (dailyChart) {
    dailyChart.destroy();
  }
  
  dailyChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'PV',
          data: chartData.pv || [],
          borderColor: colors.pv,
          backgroundColor: colors.pv + '20',
          fill: true,
          tension: 0.4
        },
        {
          label: 'Battery',
          data: chartData.battery || [],
          borderColor: colors.battery,
          backgroundColor: colors.battery + '20',
          fill: true,
          tension: 0.4
        },
        {
          label: 'Grid',
          data: chartData.grid || [],
          borderColor: colors.gridColor,
          backgroundColor: colors.gridColor + '20',
          fill: true,
          tension: 0.4
        },
        {
          label: 'Load',
          data: chartData.load || [],
          borderColor: colors.load,
          backgroundColor: colors.load + '20',
          fill: true,
          tension: 0.4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        intersect: false,
        mode: 'index'
      },
      plugins: {
        legend: {
          position: 'top',
          labels: { color: colors.text }
        },
        tooltip: {
          callbacks: {
            label: function(context) {
              return `${context.dataset.label}: ${context.raw ? context.raw.toFixed(2) : 0} kWh`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: colors.grid },
          ticks: { color: colors.text }
        },
        y: {
          grid: { color: colors.grid },
          ticks: { 
            color: colors.text,
            callback: (value) => `${value} kWh`
          }
        }
      }
    }
  });
}

// Update monthly chart
function updateMonthlyChart(chartData, month) {
  const ctx = document.getElementById('monthlyChart').getContext('2d');
  const colors = getChartColors();
  
  const daysInMonth = new Date(new Date().getFullYear(), month, 0).getDate();
  const labels = Array.from({length: daysInMonth}, (_, i) => `${i + 1}`);
  
  if (monthlyChart) {
    monthlyChart.destroy();
  }
  
  monthlyChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'PV',
          data: chartData.pv || [],
          backgroundColor: colors.pv,
          borderRadius: 4
        },
        {
          label: 'Grid',
          data: chartData.grid || [],
          backgroundColor: colors.gridColor,
          borderRadius: 4
        },
        {
          label: 'Load',
          data: chartData.load || [],
          backgroundColor: colors.load,
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          labels: { color: colors.text }
        },
        tooltip: {
          callbacks: {
            label: function(context) {
              return `${context.dataset.label}: ${context.raw ? context.raw.toFixed(1) : 0} kWh`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: colors.text }
        },
        y: {
          grid: { color: colors.grid },
          ticks: { 
            color: colors.text,
            callback: (value) => `${value} kWh`
          }
        }
      }
    }
  });
}

// Update yearly chart
function updateYearlyChart(chartData) {
  const ctx = document.getElementById('yearlyChart').getContext('2d');
  const colors = getChartColors();
  
  const months = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'];
  
  if (yearlyChart) {
    yearlyChart.destroy();
  }
  
  yearlyChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: months,
      datasets: [
        {
          label: 'PV Generation',
          data: chartData.pv || [],
          backgroundColor: colors.pv,
          borderRadius: 6
        },
        {
          label: 'Grid Import',
          data: chartData.grid || [],
          backgroundColor: colors.gridColor,
          borderRadius: 6
        },
        {
          label: 'Total Load',
          data: chartData.load || [],
          backgroundColor: colors.load,
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          labels: { 
            color: colors.text,
            usePointStyle: true,
            padding: 20
          }
        },
        tooltip: {
          callbacks: {
            label: function(context) {
              return `${context.dataset.label}: ${context.raw ? context.raw.toFixed(1) : 0} kWh`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: colors.text }
        },
        y: {
          grid: { color: colors.grid },
          ticks: { 
            color: colors.text,
            callback: (value) => `${value} kWh`
          },
          beginAtZero: true
        }
      }
    }
  });
}
