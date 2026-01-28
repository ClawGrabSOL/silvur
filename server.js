require('dotenv').config();
const express = require('express');
const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.static('public'));

// Routes
app.get('/treasury', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'treasury.html'));
});

const STATE_FILE = './treasury-state.json';

// Load state
function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    }
  } catch (e) {}
  return {
    totalSolCollected: 0,
    totalUsdcSwapped: 0,
    swapHistory: [],
  };
}

// Get silver price
async function getSilverPrice() {
  try {
    const res = await fetch('https://api.metals.live/v1/spot/silver');
    const data = await res.json();
    return data[0]?.price || 30;
  } catch (e) {
    return 30;
  }
}

// API: Get treasury stats
app.get('/api/stats', async (req, res) => {
  const state = loadState();
  const silverPrice = await getSilverPrice();
  const silverOunces = state.totalUsdcSwapped / silverPrice;
  
  res.json({
    totalSolCollected: state.totalSolCollected,
    totalUsdcSwapped: state.totalUsdcSwapped,
    silverPrice,
    silverOunces,
    swapCount: state.swapHistory.length,
    recentSwaps: state.swapHistory.slice(-10).reverse()
  });
});

// API: Get swap history
app.get('/api/history', (req, res) => {
  const state = loadState();
  res.json(state.swapHistory.reverse());
});

const PORT = process.env.PORT || 3004;
app.listen(PORT, () => {
  console.log(`🥈 Silver Treasury Dashboard at http://localhost:${PORT}`);
});
