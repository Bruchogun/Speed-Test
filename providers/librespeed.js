const HttpClient = require('../utils/httpClient');
const { ErrorHandler } = require('../utils/errorHandler');
const config = require('../config');

class LibreSpeedTest {
  constructor(testConfig = {}) {
    this.config = { ...config.defaultTestConfig, ...testConfig };
    this.client = new HttpClient(this.config.timeout);
    this.provider = config.providers.librespeed;
    this.selectedServer = null;
  }

  async runTest() {
    console.log(`\n=== Testing ${this.provider.name} ===`);
    
    try {
      const results = {
        provider: 'librespeed',
        download: null,
        upload: null,
        latency: null,
        jitter: null,
        ping: null,
        status: 'completed'
      };

      const server = await this.selectServer();
      console.log(`Using LibreSpeed server: ${server.name}`);

      console.log('Measuring latency...');
      const pingResult = await this.measureLatency(server);
      results.ping = pingResult.avg;
      results.latency = pingResult.avg;
      results.jitter = pingResult.jitter;

      console.log('Testing download speed...');
      const downloadResult = await this.measureDownload(server);
      results.download = downloadResult.speedMbps;

      console.log('Testing upload speed...');
      const uploadResult = await this.measureUpload(server);
      results.upload = uploadResult.speedMbps;

      console.log('LibreSpeed test completed:', results);
      return results;

    } catch (error) {
      const handledError = ErrorHandler.handle(error, 'LibreSpeed', 'Test execution');
      return ErrorHandler.createDefaultResult('librespeed', handledError);
    }
  }

  async selectServer() {
    if (this.selectedServer) {
      return this.selectedServer;
    }

    const servers = await this.fetchServers();

    if (!servers.length) {
      throw new Error('No LibreSpeed servers available');
    }

    // For now, simply pick the first HTTPS server returned.
    this.selectedServer = servers[0];
    return this.selectedServer;
  }

  async fetchServers() {
    try {
      const url = `${this.provider.serversUrl}?cb=${Date.now()}`;
      const response = await this.client.get(url, {
        headers: {
          'Cache-Control': 'no-cache'
        }
      });

      let data = JSON.parse(response.data);
      if (data && Array.isArray(data.servers)) {
        data = data.servers;
      }

      if (!Array.isArray(data)) {
        throw new Error('Invalid LibreSpeed servers response');
      }

      const normalized = data
        .map((server) => this.normalizeServer(server))
        .filter(Boolean);

      if (normalized.length) {
        return normalized;
      }

      console.warn('LibreSpeed API returned no usable servers, falling back to config');
      return this.provider.fallbackServers
        .map((server) => this.normalizeServer(server))
        .filter(Boolean);

    } catch (error) {
      console.warn(`Failed to fetch LibreSpeed servers: ${error.message}`);
      if (Array.isArray(this.provider.fallbackServers)) {
        const fallback = this.provider.fallbackServers
          .map((server) => this.normalizeServer(server))
          .filter(Boolean);
        if (fallback.length) {
          return fallback;
        }
      }
      return [];
    }
  }

  normalizeServer(server) {
    if (!server) {
      return null;
    }

    const ensureAbsolute = (url, base) => {
      if (!url) {
        return null;
      }

      try {
        return new URL(url).toString();
      } catch (err) {
        if (base) {
          try {
            const normalizedBase = base.endsWith('/') ? base : `${base}/`;
            return new URL(url.replace(/^\//, ''), normalizedBase).toString();
          } catch (innerErr) {
            // Fall through
          }
        }

        try {
          const providerBase = this.provider.baseUrl.endsWith('/')
            ? this.provider.baseUrl
            : `${this.provider.baseUrl}/`;
          return new URL(url.replace(/^\//, ''), providerBase).toString();
        } catch (fallbackErr) {
          return null;
        }
      }
    };

    const base = server.server || server.base || null;
    const downloadUrl = ensureAbsolute(
      server.download || server.url_dl || server.dlURL || server.downloadUrl,
      base
    );
    const uploadUrl = ensureAbsolute(
      server.upload || server.url_ul || server.ulURL || server.uploadUrl,
      base
    );
    const pingUrl = ensureAbsolute(
      server.ping || server.url_ping || server.pingURL || server.latencyUrl,
      base
    );

    if (!downloadUrl || !uploadUrl || !pingUrl) {
      return null;
    }

    const name = server.name || server.sponsor || 'LibreSpeed Server';

    return {
      name,
      downloadUrl,
      uploadUrl,
      pingUrl
    };
  }

  addCacheBuster(url) {
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}cb=${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
  }

  async measureLatency(server) {
    try {
      const targetUrl = this.addCacheBuster(server.pingUrl);
      const pingCount = Math.min(this.config.pingCount, 10);
      return await this.client.measurePing(targetUrl, pingCount, {
        headers: {
          'Cache-Control': 'no-cache'
        }
      });
    } catch (error) {
      throw ErrorHandler.handle(error, 'LibreSpeed', 'Latency measurement');
    }
  }

  async measureDownload(server) {
    try {
      // LibreSpeed: ckSize is in MEGABYTES (max 1024)
      const sizeInMB = Math.min(Math.floor(this.config.downloadSize / (1024 * 1024)), 1024);
      const url = this.buildDownloadUrl(server.downloadUrl, sizeInMB);
      
      console.log(`Requesting ${sizeInMB} MB from LibreSpeed...`);
      
      return await this.client.measureDownload(url, {
        onProgress: (bytes) => {
          process.stdout.write(`\rDownloaded: ${(bytes / 1024 / 1024).toFixed(2)} MB`);
        },
        headers: {
          'Cache-Control': 'no-cache'
        }
      });
    } catch (error) {
      throw ErrorHandler.handle(error, 'LibreSpeed', 'Download test');
    } finally {
      process.stdout.write('\n');
    }
  }

  async measureUpload(server) {
    try {
      const uploadData = Buffer.alloc(this.config.uploadSize);
      for (let i = 0; i < uploadData.length; i++) {
        uploadData[i] = Math.floor(Math.random() * 256);
      }

      const url = this.buildUploadUrl(server.uploadUrl);

      return await this.client.measureUpload(url, uploadData, {
        contentType: 'application/octet-stream',
        headers: {
          'Cache-Control': 'no-cache'
        }
      });
    } catch (error) {
      throw ErrorHandler.handle(error, 'LibreSpeed', 'Upload test');
    }
  }

  buildDownloadUrl(baseUrl, sizeInMB) {
    const url = new URL(baseUrl);

    if (!url.searchParams.has('r')) {
      url.searchParams.set('r', Math.random().toString(36).slice(2, 8));
    }

    if (/garbage\.php$/i.test(url.pathname)) {
      if (!url.searchParams.has('ckSize')) {
        url.searchParams.set('ckSize', sizeInMB.toString());
      }

      if (!url.searchParams.has('download')) {
        url.searchParams.set('download', '1');
      }
    }

    return url.toString();
  }

  buildUploadUrl(baseUrl) {
    const url = new URL(baseUrl);

    if (!url.searchParams.has('r')) {
      url.searchParams.set('r', Math.random().toString(36).slice(2, 8));
    }

    if (/upload\.php$/i.test(url.pathname) && !url.searchParams.has('upload')) {
      url.searchParams.set('upload', '1');
    }

    return url.toString();
  }
}

module.exports = LibreSpeedTest;
