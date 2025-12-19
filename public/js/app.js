/**
 * LumenTree Solar Pro - Frontend Application
 * Real-time Solar Energy Monitoring Dashboard
 */

// Global state
let socket = null;
let currentDeviceId = null;
let currentDeviceSN = null;
let dailyChart = null;
let monthlyChart = null;
let yearlyChart = null;
let isDemoMode = false;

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
    isDemoMode = data.demoMode || false;
    updateDeviceInfo(data.deviceInfo);
    updateDemoModeIndicator();
  });
  
  socket.on('deviceData', (data) => {
    console.log('Received device data:', data);
    isDemoMode = data.demoMode || false;
    updateRealtimeData(data.data);
    updateDemoModeIndicator();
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
  updateStatus('Đang kết nối...', 'yellow');
  
  // Update URL
  window.history.replaceState({}, '', `?deviceId=${deviceId}`);
  
  // Fetch device info via API
  fetch(`/api/device/${deviceId}`)
    .then(res => res.json())
    .then(data => {
      if (data.success) {
        showDashboard();
        isDemoMode = data.demoMode || false;
        updateDeviceInfo(data.device);
        updateDemoModeIndicator();
        
        if (data.realtimeData) {
          updateRealtimeData(data.realtimeData);
        }
        
        // Subscribe via socket
        socket.emit('subscribe', deviceId);
        
        // Load chart data
        loadDailyData();
        loadMonthlyData();
        loadYearlyData();
        
        updateStatus(isDemoMode ? 'Demo Mode' : 'Đang theo dõi', 'green');
      } else {
        updateStatus('Lỗi kết nối', 'red');
        alert(data.error || 'Không thể kết nối đến thiết bị');
      }
    })
    .catch(err => {
      console.error('Connection error:', err);
      updateStatus('Lỗi kết nối', 'red');
      alert('Lỗi kết nối: ' + err.message);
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

// Update demo mode indicator
function updateDemoModeIndicator() {
  let demoBadge = document.getElementById('demoBadge');
  
  if (isDemoMode) {
    if (!demoBadge) {
      demoBadge = document.createElement('div');
      demoBadge.id = 'demoBadge';
      demoBadge.className = 'fixed top-20 right-4 z-50 px-4 py-2 bg-orange-500 text-white font-semibold rounded-lg shadow-lg flex items-center gap-2 animate-pulse';
      demoBadge.innerHTML = `
        <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
        </svg>
        <span>DEMO MODE</span>
      `;
      document.body.appendChild(demoBadge);
    }
    demoBadge.style.display = 'flex';
  } else if (demoBadge) {
    demoBadge.style.display = 'none';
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

// Update real-time data
function updateRealtimeData(data) {
  if (!data) return;
  
  // Update status
  if (data.online) {
    updateStatus('Đang theo dõi', 'green');
  }
  
  // PV Power
  const pvPower = data.pvPower || 0;
  document.getElementById('pvPowerValue').textContent = formatPower(pvPower);
  document.getElementById('pvVoltageValue').textContent = `PV1: ${data.pv1Voltage || 0}V / PV2: ${data.pv2Voltage || 0}V`;
  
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
  document.getElementById('gridVoltageValue').textContent = `${data.gridVoltage || 0}V / ${data.gridFrequency || 0}Hz`;
  
  // AC Output
  document.getElementById('acPowerValue').textContent = formatPower(data.acOutputPower || 0);
  document.getElementById('acVoltageValue').textContent = `${data.acOutputVoltage || 0}V / ${data.acOutputFrequency || 0}Hz`;
  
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
    grid: '#3b82f6',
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
          borderColor: '#3b82f6',
          backgroundColor: '#3b82f620',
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
              return `${context.dataset.label}: ${context.raw.toFixed(2)} kWh`;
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
          backgroundColor: '#3b82f6',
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
              return `${context.dataset.label}: ${context.raw.toFixed(1)} kWh`;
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
          backgroundColor: '#3b82f6',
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
              return `${context.dataset.label}: ${context.raw.toFixed(1)} kWh`;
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
