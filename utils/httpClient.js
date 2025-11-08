const https = require('https');
const http = require('http');
const { URL } = require('url');
const { performance } = require('perf_hooks');

class HttpClient {
  constructor(timeout = 60000) {
    this.timeout = timeout;
  }

  async get(url, options = {}) {
    return this._get(url, options, 0);
  }

  _get(url, options, redirectCount) {
    return new Promise((resolve, reject) => {
      if (redirectCount > 5) {
        return reject(new Error('Too many redirects'));
      }

      const urlObj = new URL(url);
      const protocol = urlObj.protocol === 'https:' ? https : http;
      const requestOptions = { ...options };

      const req = protocol.get(urlObj, requestOptions, (res) => {
        if (res.statusCode && [301, 302, 303, 307, 308].includes(res.statusCode)) {
          const location = res.headers.location;
          if (!location) {
            res.resume();
            return reject(new Error('Redirect response missing Location header'));
          }
          const redirectUrl = new URL(location, urlObj);
          res.resume();
          return resolve(this._get(redirectUrl.toString(), options, redirectCount + 1));
        }

        let data = Buffer.alloc(0);

        res.on('data', chunk => {
          data = Buffer.concat([data, chunk]);
        });

        res.on('end', () => {
          resolve({
            data: data.toString(),
            buffer: data,
            statusCode: res.statusCode,
            headers: res.headers
          });
        });
      });

      req.on('error', reject);
      req.setTimeout(this.timeout, () => {
        req.destroy(new Error('Request timeout'));
      });
    });
  }

  post(url, data, options = {}) {
    return new Promise((resolve, reject) => {
      const urlObj = new URL(url);
      const protocol = urlObj.protocol === 'https:' ? https : http;
      
      const postData = typeof data === 'string' ? data : JSON.stringify(data);
      
      const reqOptions = {
        method: 'POST',
        headers: {
          'Content-Type': options.contentType || 'application/octet-stream',
          'Content-Length': Buffer.byteLength(postData),
          ...options.headers
        },
        timeout: this.timeout
      };

      const req = protocol.request(url, reqOptions, (res) => {
        let responseData = '';
        
        res.on('data', chunk => {
          responseData += chunk;
        });
        
        res.on('end', () => {
          resolve({
            data: responseData,
            statusCode: res.statusCode,
            headers: res.headers
          });
        });
      });

      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });

      req.write(postData);
      req.end();
    });
  }

  async measureDownload(url, options = {}) {
    return this._measureDownload(url, options, 0);
  }

  _measureDownload(url, options, redirectCount) {
    return new Promise((resolve, reject) => {
      if (redirectCount > 5) {
        return reject(new Error('Too many redirects during download'));
      }

      const urlObj = new URL(url);
      const protocol = urlObj.protocol === 'https:' ? https : http;
      const { onProgress, ...requestOptions } = options;

      const startTime = performance.now();
      let downloaded = 0;
      const chunks = [];

      const req = protocol.get(urlObj, requestOptions, (res) => {
        if (res.statusCode && [301, 302, 303, 307, 308].includes(res.statusCode)) {
          const location = res.headers.location;
          if (!location) {
            res.resume();
            return reject(new Error('Redirect response missing Location header'));
          }
          const redirectUrl = new URL(location, urlObj);
          res.resume();
          return resolve(this._measureDownload(redirectUrl.toString(), options, redirectCount + 1));
        }

        if (res.statusCode && res.statusCode >= 400) {
          const statusError = new Error(`Download request failed with status ${res.statusCode}`);
          res.resume();
          return reject(statusError);
        }

        res.on('data', chunk => {
          downloaded += chunk.length;
          chunks.push(chunk);

          if (onProgress) {
            onProgress(downloaded);
          }
        });

        res.on('end', () => {
          const endTime = performance.now();
          const durationMs = endTime - startTime;
          const durationSec = durationMs / 1000;
          const speedBps = downloaded / durationSec;
          const speedMbps = (speedBps * 8) / 1000000;

          resolve({
            bytes: downloaded,
            durationMs,
            speedMbps,
            buffer: Buffer.concat(chunks)
          });
        });
      });

      req.on('error', reject);
      req.setTimeout(this.timeout, () => {
        req.destroy(new Error('Download timeout'));
      });
    });
  }

  measureUpload(url, data, options = {}) {
    return new Promise((resolve, reject) => {
      const urlObj = new URL(url);
      const protocol = urlObj.protocol === 'https:' ? https : http;
      
      const uploadData = data instanceof Buffer ? data : Buffer.from(data);
      const startTime = performance.now();

      const reqOptions = {
        method: 'POST',
        headers: {
          'Content-Type': options.contentType || 'application/octet-stream',
          'Content-Length': uploadData.length,
          ...options.headers
        },
        timeout: this.timeout
      };

      const req = protocol.request(url, reqOptions, (res) => {
        let responseData = '';
        
        res.on('data', chunk => {
          responseData += chunk;
        });
        
        res.on('end', () => {
          const endTime = performance.now();
          const durationMs = endTime - startTime;
          const durationSec = durationMs / 1000;
          const speedBps = uploadData.length / durationSec;
          const speedMbps = (speedBps * 8) / 1000000;
          
          resolve({
            bytes: uploadData.length,
            durationMs,
            speedMbps,
            response: responseData
          });
        });
      });

      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Upload timeout'));
      });

      req.write(uploadData);
      req.end();
    });
  }

  async measurePing(url, count = 10, requestOptions = {}) {
    const pings = [];
    
    for (let i = 0; i < count; i++) {
      const start = performance.now();
      try {
        await this.get(url, requestOptions);
        const end = performance.now();
        pings.push(end - start);
      } catch (err) {
        console.warn(`Ping ${i + 1} failed: ${err.message}`);
      }
    }
    
    if (pings.length === 0) {
      return { avg: null, min: null, max: null, jitter: null };
    }
    
    const avg = pings.reduce((a, b) => a + b, 0) / pings.length;
    const min = Math.min(...pings);
    const max = Math.max(...pings);
    
    const variance = pings.reduce((sum, ping) => 
      sum + Math.pow(ping - avg, 2), 0) / pings.length;
    const jitter = Math.sqrt(variance);
    
    return { avg, min, max, jitter, samples: pings.length };
  }
}

module.exports = HttpClient;