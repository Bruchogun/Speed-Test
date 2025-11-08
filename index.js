const Database = require('./database/db');
const CloudflareSpeedTest = require('./providers/cloudflare');
// const LibreSpeedTest = require('./providers/librespeed');
// const FastComSpeedTest = require('./providers/fastcom');
const config = require('./config');

class SpeedTestRunner {
  constructor(customConfig = {}) {
    // CORRECTLY MERGE CONFIG FROM config.js
    this.config = { ...config.defaultTestConfig, ...customConfig };
    this.db = new Database();
    this.results = [];
  }

  async init() {
    await this.db.init();
  }

  async runAllTests() {
    console.log('╔═══════════════════════════════════════════════╗');
    console.log('║     Internet Speed Test Suite v2.0            ║');
    console.log('╚═══════════════════════════════════════════════╝\n');
    
    console.log('Test Configuration:');
    console.log(`- Download Size: ${(this.config.downloadSize / 1024 / 1024).toFixed(0)} MB`);
    console.log(`- Upload Size: ${(this.config.uploadSize / 1024 / 1024).toFixed(0)} MB`);
    console.log(`- Ping Count: ${this.config.pingCount}`);
    console.log(`- Timeout: ${this.config.timeout / 1000}s`);
    console.log('');

    const cloudflare = new CloudflareSpeedTest(this.config);
    const cloudflareResult = await cloudflare.runTest();
    await this.db.saveResult('cloudflare', cloudflareResult, this.config);
    this.results.push(cloudflareResult);

    // const librespeed = new LibreSpeedTest(this.config);
    // const librespeedResult = await librespeed.runTest();
    // await this.db.saveResult('librespeed', librespeedResult, this.config);
    // this.results.push(librespeedResult);

    // const fastcom = new FastComSpeedTest(this.config);
    // const fastcomResult = await fastcom.runTest();
    // await this.db.saveResult('fast.com', fastcomResult, this.config);
    // this.results.push(fastcomResult);

    await this.displayResults();
  }

  async runSingleTest(providerName) {
    console.log(`\nRunning test for: ${providerName}`);
    
    let test, result;
    
    switch (providerName.toLowerCase()) {
      case 'cloudflare':
        test = new CloudflareSpeedTest(this.config);
        result = await test.runTest();
        await this.db.saveResult('cloudflare', result, this.config);
        break;
      case 'librespeed':
        test = new LibreSpeedTest(this.config);
        result = await test.runTest();
        await this.db.saveResult('librespeed', result, this.config);
        break;
      case 'fastcom':
      case 'fast.com':
        test = new FastComSpeedTest(this.config);
        result = await test.runTest();
        await this.db.saveResult('fast.com', result, this.config);
        break;
      default:
        console.error(`Unknown provider: ${providerName}`);
        return;
    }
    
    this.results.push(result);
    await this.displayResults();
  }

  async displayResults() {
    console.log('\n╔═══════════════════════════════════════════════╗');
    console.log('║           Current Test Results                ║');
    console.log('╚═══════════════════════════════════════════════╝\n');
    
    console.table(this.results.map(r => ({
      Provider: r.provider,
      'Download (Mbps)': r.download ? r.download.toFixed(2) : 'N/A',
      'Upload (Mbps)': r.upload ? r.upload.toFixed(2) : 'N/A',
      'Latency (ms)': r.latency ? r.latency.toFixed(2) : 'N/A',
      'Jitter (ms)': r.jitter ? r.jitter.toFixed(2) : 'N/A',
      Status: r.status
    })));

    const comparison = await this.db.getLatestByProvider();
    
    console.log('\n╔═══════════════════════════════════════════════╗');
    console.log('║        Latest Results by Provider             ║');
    console.log('╚═══════════════════════════════════════════════╝\n');
    
    console.table(comparison.map(r => ({
      Provider: r.provider,
      'Download (Mbps)': r.download_mbps ? r.download_mbps.toFixed(2) : 'N/A',
      'Upload (Mbps)': r.upload_mbps ? r.upload_mbps.toFixed(2) : 'N/A',
      'Latency (ms)': r.latency_ms ? r.latency_ms.toFixed(2) : 'N/A',
      'Timestamp': new Date(r.timestamp).toLocaleString()
    })));
  }

  async displayStats() {
    console.log('\n╔═══════════════════════════════════════════════╗');
    console.log('║          Historical Statistics                ║');
    console.log('╚═══════════════════════════════════════════════╝\n');

    for (const provider of ['cloudflare', 'librespeed', 'fast.com']) {
      const stats = await this.db.getProviderStats(provider);
      
      if (stats) {
        console.log(`\n${provider.toUpperCase()}:`);
        console.log(`  Tests: ${stats.test_count}`);
        console.log(`  Avg Download: ${stats.avg_download ? stats.avg_download.toFixed(2) : 'N/A'} Mbps`);
        console.log(`  Max Download: ${stats.max_download ? stats.max_download.toFixed(2) : 'N/A'} Mbps`);
        console.log(`  Min Download: ${stats.min_download ? stats.min_download.toFixed(2) : 'N/A'} Mbps`);
        console.log(`  Avg Upload: ${stats.avg_upload ? stats.avg_upload.toFixed(2) : 'N/A'} Mbps`);
        console.log(`  Avg Latency: ${stats.avg_latency ? stats.avg_latency.toFixed(2) : 'N/A'} ms`);
      }
    }
  }

  async close() {
    await this.db.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  
  // START WITH CONFIG.JS DEFAULTS, then override with CLI args
  const customConfig = {};

  let command = 'all';
  let provider = null;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    
    if (arg === '--download-size' && args[i + 1]) {
      customConfig.downloadSize = parseInt(args[i + 1]) * 1024 * 1024;
      i++;
    } else if (arg === '--upload-size' && args[i + 1]) {
      customConfig.uploadSize = parseInt(args[i + 1]) * 1024 * 1024;
      i++;
    } else if (arg === '--ping-count' && args[i + 1]) {
      customConfig.pingCount = parseInt(args[i + 1]);
      i++;
    } else if (arg === '--timeout' && args[i + 1]) {
      customConfig.timeout = parseInt(args[i + 1]) * 1000;
      i++;
    } else if (arg === '--provider' && args[i + 1]) {
      command = 'single';
      provider = args[i + 1];
      i++;
    } else if (arg === '--stats') {
      command = 'stats';
    } else if (arg === '--help') {
      console.log(`
Internet Speed Test Suite v2.0

Usage:
  node index.js [options]

Options:
  --download-size <MB>    Download test size in MB (default: from config.js)
  --upload-size <MB>      Upload test size in MB (default: from config.js)
  --ping-count <count>    Number of ping tests (default: from config.js)
  --timeout <seconds>     Request timeout in seconds (default: from config.js)
  --provider <name>       Test specific provider (cloudflare, librespeed, fastcom)
  --stats                 Show historical statistics
  --help                  Show this help message

Examples:
  node index.js                                    # Run all tests with config.js defaults
  node index.js --download-size 50 --upload-size 20
  node index.js --provider cloudflare
  node index.js --stats
      `);
      process.exit(0);
    }
  }

  const runner = new SpeedTestRunner(customConfig);

  try {
    await runner.init();

    if (command === 'stats') {
      await runner.displayStats();
    } else if (command === 'single' && provider) {
      await runner.runSingleTest(provider);
    } else {
      await runner.runAllTests();
    }

  } catch (error) {
    console.error('Fatal error:', error);
  } finally {
    await runner.close();
  }
}

if (require.main === module) {
  main().catch(console.error);
}

module.exports = { SpeedTestRunner, Database };