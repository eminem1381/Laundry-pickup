const http = require('http');
const url = require('url');

// Step 1: Test /api/auth/me without session (should return ok: false)
console.log('\n=== STEP 1: Test /api/auth/me without authentication ===');
const req1 = http.get('http://localhost:3000/api/auth/me', (res) => {
  console.log(`Status: ${res.statusCode}`);
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('Response:', data);
    
    // Step 2: Test login endpoint to get session
    console.log('\n=== STEP 2: Test /api/auth/login ===');
    const loginData = JSON.stringify({ login: 'admin', password: 'admin1234' });
    const options = {
      hostname: 'localhost',
      port: 3000,
      path: '/api/auth/login',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(loginData)
      }
    };
    
    const req2 = http.request(options, (res) => {
      console.log(`Status: ${res.statusCode}`);
      console.log('Set-Cookie headers:', res.headers['set-cookie']);
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log('Response:', data);
        console.log('\n✅ Auth flow test complete');
        process.exit(0);
      });
    });
    
    req2.on('error', (err) => {
      console.error('Error:', err);
      process.exit(1);
    });
    
    req2.write(loginData);
    req2.end();
  });
});

req1.on('error', (err) => {
  console.error('Error:', err);
  process.exit(1);
});
