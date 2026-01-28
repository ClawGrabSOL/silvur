require('dotenv').config();
const { Connection, PublicKey, Keypair, Transaction, VersionedTransaction, LAMPORTS_PER_SOL } = require('@solana/web3.js');
const fetch = require('node-fetch');
const bs58 = require('bs58');
const fs = require('fs');

// Config
const HELIUS_RPC = process.env.HELIUS_RPC || 'https://api.mainnet-beta.solana.com';
const WALLET_TO_MONITOR = process.env.WALLET_TO_MONITOR; // Creator fee wallet
const TREASURY_PRIVATE_KEY = process.env.TREASURY_PRIVATE_KEY; // Wallet that swaps & holds USDC
const MIN_SOL_TO_SWAP = parseFloat(process.env.MIN_SOL_TO_SWAP || '0.01'); // Minimum SOL before swapping
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

// State file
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
    lastCheckedSignature: null
  };
}

// Save state
function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

// Get silver price
async function getSilverPrice() {
  try {
    // Using a free API for silver spot price
    const res = await fetch('https://api.metals.live/v1/spot/silver');
    const data = await res.json();
    return data[0]?.price || 30; // Default to $30/oz if API fails
  } catch (e) {
    console.log('Could not fetch silver price, using $30/oz default');
    return 30;
  }
}

// Jupiter swap quote
async function getSwapQuote(inputMint, outputMint, amount) {
  const url = `https://quote-api.jup.ag/v6/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=100`;
  const res = await fetch(url);
  return res.json();
}

// Execute Jupiter swap
async function executeSwap(connection, wallet, quote) {
  const swapUrl = 'https://quote-api.jup.ag/v6/swap';
  const res = await fetch(swapUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey: wallet.publicKey.toBase58(),
      wrapAndUnwrapSol: true,
    })
  });
  
  const { swapTransaction } = await res.json();
  const txBuffer = Buffer.from(swapTransaction, 'base64');
  const tx = VersionedTransaction.deserialize(txBuffer);
  tx.sign([wallet]);
  
  const signature = await connection.sendRawTransaction(tx.serialize());
  await connection.confirmTransaction(signature, 'confirmed');
  
  return signature;
}

// Main bot
async function main() {
  console.log('🥈 Silver Treasury Bot Starting...\n');
  
  if (!WALLET_TO_MONITOR) {
    console.error('❌ WALLET_TO_MONITOR not set in .env');
    process.exit(1);
  }
  
  if (!TREASURY_PRIVATE_KEY) {
    console.error('❌ TREASURY_PRIVATE_KEY not set in .env');
    process.exit(1);
  }

  const connection = new Connection(HELIUS_RPC, 'confirmed');
  const monitorPubkey = new PublicKey(WALLET_TO_MONITOR);
  
  // Load treasury wallet
  let treasuryWallet;
  try {
    const secretKey = TREASURY_PRIVATE_KEY.includes(',') 
      ? new Uint8Array(TREASURY_PRIVATE_KEY.split(',').map(n => parseInt(n.trim())))
      : bs58.decode(TREASURY_PRIVATE_KEY);
    treasuryWallet = Keypair.fromSecretKey(secretKey);
  } catch (e) {
    console.error('❌ Invalid TREASURY_PRIVATE_KEY');
    process.exit(1);
  }

  console.log('📍 Monitoring wallet:', WALLET_TO_MONITOR);
  console.log('💰 Treasury wallet:', treasuryWallet.publicKey.toBase58());
  console.log('💵 Min SOL to swap:', MIN_SOL_TO_SWAP);
  console.log('');

  let state = loadState();

  // Check balance and swap loop
  async function checkAndSwap() {
    try {
      // Get SOL balance of monitored wallet
      const balance = await connection.getBalance(monitorPubkey);
      const solBalance = balance / LAMPORTS_PER_SOL;
      
      console.log(`\n⏰ ${new Date().toISOString()}`);
      console.log(`   SOL Balance: ${solBalance.toFixed(4)} SOL`);

      if (solBalance >= MIN_SOL_TO_SWAP) {
        console.log(`   🔄 Swapping ${solBalance.toFixed(4)} SOL to USDC...`);
        
        // Get quote
        const amountLamports = Math.floor((solBalance - 0.001) * LAMPORTS_PER_SOL); // Keep 0.001 for fees
        const quote = await getSwapQuote(
          'So11111111111111111111111111111111111111112', // SOL
          USDC_MINT,
          amountLamports
        );

        if (quote.error) {
          console.log(`   ❌ Quote error: ${quote.error}`);
          return;
        }

        const usdcAmount = parseInt(quote.outAmount) / 1e6;
        console.log(`   📊 Quote: ${solBalance.toFixed(4)} SOL → ${usdcAmount.toFixed(2)} USDC`);

        // Execute swap
        const sig = await executeSwap(connection, treasuryWallet, quote);
        console.log(`   ✅ Swap complete! Tx: ${sig}`);

        // Update state
        state.totalSolCollected += solBalance;
        state.totalUsdcSwapped += usdcAmount;
        state.swapHistory.push({
          timestamp: Date.now(),
          solAmount: solBalance,
          usdcAmount: usdcAmount,
          signature: sig
        });
        saveState(state);

        // Get silver equivalent
        const silverPrice = await getSilverPrice();
        const silverOunces = usdcAmount / silverPrice;
        console.log(`   🥈 Silver equivalent: ${silverOunces.toFixed(4)} oz @ $${silverPrice}/oz`);
      } else {
        console.log(`   ⏳ Waiting for more SOL (min: ${MIN_SOL_TO_SWAP})`);
      }

      // Show totals
      const silverPrice = await getSilverPrice();
      const totalSilver = state.totalUsdcSwapped / silverPrice;
      console.log(`\n   📈 TOTALS:`);
      console.log(`      SOL collected: ${state.totalSolCollected.toFixed(4)} SOL`);
      console.log(`      USDC treasury: $${state.totalUsdcSwapped.toFixed(2)}`);
      console.log(`      Silver equiv:  ${totalSilver.toFixed(4)} oz`);

    } catch (error) {
      console.error('Error:', error.message);
    }
  }

  // Initial check
  await checkAndSwap();

  // Check every 60 seconds
  setInterval(checkAndSwap, 60000);
  
  console.log('\n🔄 Checking every 60 seconds... Press Ctrl+C to stop.\n');
}

main().catch(console.error);
