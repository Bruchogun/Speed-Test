const HttpClient = require('../utils/httpClient');
const { ErrorHandler } = require('../utils/errorHandler');
const config = require('../config');

class CloudflareSpeedTest {
  constructor(testConfig = {}) {
    this.config = { ...config.defaultTestConfig, ...testConfig };
    this.client = new HttpClient(this.config.timeout);
    this.provider = config.providers.cloudflare;
  }

  async runTest() {
    console.log(`\n=== Testing ${this.provider.name} ===`);
    
    try {
      const results = {
        provider: 'cloudflare',
        download: null,
        upload: null,
        latency: null,
        jitter: null,
        ping: null,
        status: 'completed'
      };

      console.log('Measuring latency...');
      const pingResult = await this.measureLatency();
      results.ping = pingResult.avg;
      results.latency = pingResult.avg;
      results.jitter = pingResult.jitter;

      console.log('Testing download speed...');
      const downloadResult = await this.measureDownload();
      results.download = downloadResult.speedMbps;

      console.log('Testing upload speed...');
      const uploadResult = await this.measureUpload();
      results.upload = uploadResult.speedMbps;

      console.log('Cloudflare test completed:', results);
      return results;

    } catch (error) {
      const handledError = ErrorHandler.handle(error, 'Cloudflare', 'Test execution');
      return ErrorHandler.createDefaultResult('cloudflare', handledError);
    }
  }

  async measureLatency() {
    try {
      return await this.client.measurePing(
        this.provider.pingUrl,
        this.config.pingCount
      );
    } catch (error) {
      throw ErrorHandler.handle(error, 'Cloudflare', 'Latency measurement');
    }
  }

  async measureDownload() {
    try {
      const url = `${this.provider.downloadUrl}?bytes=${this.config.downloadSize}`;
      return await this.client.measureDownload(url, {
        onProgress: (bytes) => {
          process.stdout.write(`\rDownloaded: ${(bytes / 1024 / 1024).toFixed(2)} MB`);
        }
      });
    } catch (error) {
      throw ErrorHandler.handle(error, 'Cloudflare', 'Download test');
    } finally {
      process.stdout.write('\n');
    }
  }

  async measureUpload() {
    try {
      const uploadData = Buffer.alloc(this.config.uploadSize);
      for (let i = 0; i < uploadData.length; i++) {
        uploadData[i] = Math.floor(Math.random() * 256);
      }

      return await this.client.measureUpload(this.provider.uploadUrl, uploadData);
    } catch (error) {
      throw ErrorHandler.handle(error, 'Cloudflare', 'Upload test');
    }
  }
}

module.exports = CloudflareSpeedTest;