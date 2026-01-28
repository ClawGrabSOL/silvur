const fetch = require('node-fetch');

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

module.exports = async function handler(req, res) {
  // Since Vercel is serverless, we can't persist state in a file
  // Return placeholder data or connect to a database
  const state = {
    totalSolCollected: 0,
    totalUsdcSwapped: 0,
    swapHistory: [],
  };
  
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
};
