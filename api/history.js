module.exports = async function handler(req, res) {
  // Since Vercel is serverless, we can't persist state in a file
  // Return empty array or connect to a database
  res.json([]);
};
