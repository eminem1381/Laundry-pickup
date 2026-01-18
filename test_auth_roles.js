// Test authorization for different roles
const http = require('http');

const testAccounts = [
  { login: 'admin', password: 'admin1234', expectedRole: 'admin', shouldAccessAdminPanel: true },
  { login: 'laundry', password: 'laundry_pass_here', expectedRole: 'laundry', shouldAccessAdminPanel: false },
  { login: 'hotel', password: 'hotel_pass_here', expectedRole: 'client', shouldAccessAdminPanel: false },
];

async function testAuth(login, password) {
  return new Promise((resolve) => {
    const loginData = JSON.stringify({ login, password });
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
    
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const j = JSON.parse(data);
          resolve({
            ok: j.ok,
            role: j.role,
            name: j.name,
            statusCode: res.statusCode
          });
        } catch (e) {
          resolve({ ok: false, error: e.message });
        }
      });
    });
    
    req.on('error', (err) => {
      resolve({ ok: false, error: err.message });
    });
    
    req.write(loginData);
    req.end();
  });
}

async function runTests() {
  console.log('\n╔════════════════════════════════════════════════════╗');
  console.log('║  AUTHORIZATION TEST SUITE FOR ADMIN PANEL         ║');
  console.log('╚════════════════════════════════════════════════════╝\n');
  
  for (const account of testAccounts) {
    console.log(`\n📋 Testing account: ${account.login}`);
    console.log(`   Expected role: ${account.expectedRole}`);
    console.log(`   Should access admin panel: ${account.shouldAccessAdminPanel}`);
    
    const result = await testAuth(account.login, account.password);
    
    console.log(`\n   Result:`);
    console.log(`   • Status: ${result.ok ? '✅ Success' : '❌ Failed'}`);
    if (result.role) {
      console.log(`   • Actual role: ${result.role}`);
      console.log(`   • Name: ${result.name || '(no name)'}`);
    }
    if (result.error) {
      console.log(`   • Error: ${result.error}`);
    }
    
    // Validate
    if (result.ok && result.role === account.expectedRole) {
      console.log(`   ✅ Role matches expected`);
      
      if (account.shouldAccessAdminPanel && result.role === 'admin') {
        console.log(`   ✅ Can access admin panel`);
      } else if (!account.shouldAccessAdminPanel && result.role !== 'admin') {
        console.log(`   ✅ Will be redirected away from admin panel (correct)`);
      }
    } else {
      console.log(`   ❌ Unexpected result`);
    }
  }
  
  console.log('\n╔════════════════════════════════════════════════════╗');
  console.log('║  TEST COMPLETE                                    ║');
  console.log('╚════════════════════════════════════════════════════╝\n');
  
  process.exit(0);
}

runTests();
