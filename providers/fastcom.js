const HttpClient = require('../utils/httpClient');
const { ErrorHandler } = require('../utils/errorHandler');
const config = require('../config');
const { performance } = require('perf_hooks');

class FastComSpeedTest {
  constructor(testConfig = {}) {
    this.config = { ...config.defaultTestConfig, ...testConfig };
    this.client = new HttpClient(this.config.timeout);
    this.provider = config.providers.fastcom;
    this.token = null;
  }

  async runTest() {
    console.log(`\n=== Testing ${this.provider.name} ===`);
    
    try {
      const results = {
        provider: 'fast.com',
        download: null,
        upload: null,
        latency: null,
        jitter: null,
        ping: null,
        status: 'completed'
      };

      console.log('Getting Fast.com token...');
      await this.getToken();

      console.log('Getting test targets...');
      const targets = await this.getTestTargets();

      if (!targets || targets.length === 0) {
        throw new Error('No test targets available');
      }

      // Use multiple targets for better accuracy
      const testTargets = targets.slice(0, Math.min(5, targets.length));
      console.log(`Using ${testTargets.length} targets for testing`);

      // Ping test on first target
      console.log('Measuring latency...');
  const pingResult = await this.measureLatency(testTargets[0]);
      results.ping = pingResult.avg;
      results.latency = pingResult.avg;
      results.jitter = pingResult.jitter;

      // Download test using multiple targets (Fast.com approach)
      console.log('Testing download speed...');
  const downloadResult = await this.measureDownloadMultiple(testTargets);
      results.download = downloadResult.speedMbps;

      // Upload test - Fast.com doesn't support arbitrary uploads via their API
      console.log('Upload test not available (Fast.com API limitation)');
      results.upload = null;

      console.log('Fast.com test completed:', results);
      return results;

    } catch (error) {
      const handledError = ErrorHandler.handle(error, 'Fast.com', 'Test execution');
      return ErrorHandler.createDefaultResult('fast.com', handledError);
    }
  }

  async getToken() {
    try {
      const response = await this.client.get(this.provider.tokenUrl);
      
      const patterns = [
        /token["\s:]+["']([a-zA-Z0-9_-]+)["']/,
        /"token"\s*:\s*"([^"]+)"/,
        /token=([a-zA-Z0-9_-]+)/,
        /var token = ["']([^"']+)["']/
      ];
      
      for (const pattern of patterns) {
        const match = response.data.match(pattern);
        if (match && match[1]) {
          this.token = match[1];
          console.log(`Token acquired: ${this.token.substring(0, 10)}...`);
          return;
        }
      }
      
      const appJsMatch = response.data.match(/src=["']([^"']*app[^"']*.js)["']/);
      if (appJsMatch) {
        const appJsUrl = appJsMatch[1].startsWith('http') 
          ? appJsMatch[1] 
          : `https://fast.com${appJsMatch[1]}`;
        
        const appJsResponse = await this.client.get(appJsUrl);
        
        for (const pattern of patterns) {
          const match = appJsResponse.data.match(pattern);
          if (match && match[1]) {
            this.token = match[1];
            console.log(`Token acquired from app.js: ${this.token.substring(0, 10)}...`);
            return;
          }
        }
      }
      
      throw new Error('Could not extract token from Fast.com');
    } catch (error) {
      throw ErrorHandler.handle(error, 'Fast.com', 'Token acquisition');
    }
  }

  async getTestTargets() {
    try {
      if (!this.token) {
        throw new Error('No token available');
      }

      const url = `${this.provider.apiUrl}?https=true&token=${this.token}&urlCount=5`;
      const response = await this.client.get(url);
      
      const data = JSON.parse(response.data);
      const rawTargets = data.targets || data;
      
      if (!Array.isArray(rawTargets) || rawTargets.length === 0) {
        throw new Error('Invalid targets response from API');
      }

      const normalized = rawTargets
        .map(target => {
          const downloadUrl = target.url || target.download?.url;
          const latencyUrl = target.latency?.url || downloadUrl;

          if (!downloadUrl) {
            return null;
          }

          return {
            downloadUrl,
            latencyUrl,
            raw: target
          };
        })
        .filter(Boolean);

      if (normalized.length === 0) {
        throw new Error('No usable targets returned from API');
      }

      return normalized;
    } catch (error) {
      throw ErrorHandler.handle(error, 'Fast.com', 'Getting test targets');
    }
  }

  async measureLatency(target) {
    try {
      const latencyUrl = target.latencyUrl || target.downloadUrl;
      const pingCount = Math.min(this.config.pingCount, 10);

      let samples = await this.collectPingSamples(latencyUrl, pingCount, {
        headers: {
          Range: 'bytes=0-0'
        }
      });

      if (samples.length === 0) {
        samples = await this.collectPingSamples(latencyUrl, pingCount);
      }

      return this.calculatePingStats(samples);
    } catch (error) {
      throw ErrorHandler.handle(error, 'Fast.com', 'Latency measurement');
    }
  }

  async measureDownloadMultiple(targets) {
    try {
      // Fast.com uses multiple parallel downloads from different targets
      // Each URL downloads ~25MB, so we need multiple connections
      const startTime = performance.now();
      let totalBytes = 0;
      
      const downloadPromises = targets.map(async (target) => {
        const downloadUrl = this.addCacheBuster(target.downloadUrl);
        try {
          const result = await this.client.measureDownload(downloadUrl, {
            onProgress: (bytes) => {
              // Progress tracking handled per stream
            }
          });
          return result.bytes;
        } catch (err) {
          console.warn(`Target ${downloadUrl} failed: ${err.message}`);
          return 0;
        }
      });

      const bytesArray = await Promise.all(downloadPromises);
      totalBytes = bytesArray.reduce((sum, bytes) => sum + bytes, 0);
      
      const endTime = performance.now();
      const durationMs = endTime - startTime;
      const durationSec = durationMs / 1000;
      const speedBps = totalBytes / durationSec;
      const speedMbps = (speedBps * 8) / 1000000;
      
      console.log(`Downloaded ${(totalBytes / 1024 / 1024).toFixed(2)} MB total`);
      
      return {
        bytes: totalBytes,
        durationMs,
        speedMbps
      };
    } catch (error) {
      throw ErrorHandler.handle(error, 'Fast.com', 'Download test');
    }
  }

  addCacheBuster(url) {
    if (!url) {
      return url;
    }

    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}cb=${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  }

  async collectPingSamples(url, count, requestOptions = {}) {
    if (!url) {
      return [];
    }

    const samples = [];
    const attempts = Math.max(1, count);

    for (let i = 0; i < attempts; i++) {
      const pingUrl = this.addCacheBuster(url);
      const start = performance.now();
      try {
        await this.client.get(pingUrl, requestOptions);
        const end = performance.now();
        samples.push(end - start);
      } catch (err) {
        console.warn(`Fast.com ping ${i + 1} failed: ${err.message}`);
      }
    }

    return samples;
  }

  calculatePingStats(samples) {
    if (!samples || samples.length === 0) {
      return { avg: null, min: null, max: null, jitter: null, samples: 0 };
    }

    const total = samples.reduce((sum, value) => sum + value, 0);
    const avg = total / samples.length;
    const min = Math.min(...samples);
    const max = Math.max(...samples);
    const variance = samples.reduce((sum, value) => sum + Math.pow(value - avg, 2), 0) / samples.length;
    const jitter = Math.sqrt(variance);

    return { avg, min, max, jitter, samples: samples.length };
  }
}

module.exports = FastComSpeedTest;