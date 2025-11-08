module.exports = {
  // Default test configurations
  defaultTestConfig: {
    downloadSize: 100 * 1024 * 1024, // 500 MB
    uploadSize: 10 * 1024 * 1024,    // 50 MB
    testDuration: 30000,              // 30 seconds
    pingCount: 30,
    timeout: 60000                    // 60 seconds
  },
  
  // Provider endpoints
  providers: {
    cloudflare: {
      name: 'Cloudflare',
      baseUrl: 'https://speed.cloudflare.com',
      pingUrl: 'https://speed.cloudflare.com/__down?bytes=0',
      downloadUrl: 'https://speed.cloudflare.com/__down',
      uploadUrl: 'https://speed.cloudflare.com/__up'
    },
    librespeed: {
      name: 'LibreSpeed',
      baseUrl: 'https://librespeed.org',
      pingUrl: 'https://librespeed.org/empty.php',
      downloadUrl: 'https://librespeed.org/garbage.php',
      uploadUrl: 'https://librespeed.org/upload.php',
      serversUrl: 'https://librespeed.org/api/servers.json',
      fallbackServers: [
        {
          name: 'LibreSpeed (Fallback)',
          download: 'https://librespeed.org/backend/garbage.php',
          upload: 'https://librespeed.org/backend/upload.php',
          ping: 'https://librespeed.org/backend/empty.php'
        }
      ]
    },
    fastcom: {
      name: 'Fast.com',
      baseUrl: 'https://fast.com',
      apiUrl: 'https://api.fast.com/netflix/speedtest/v2',
      tokenUrl: 'https://fast.com/'
    }
  }
};