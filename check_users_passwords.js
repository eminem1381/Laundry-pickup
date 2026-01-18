const db = require('better-sqlite3')('db.sqlite');

const users = db.prepare(`
  SELECT login, role, 
    CASE 
      WHEN passHash IS NOT NULL AND LENGTH(passHash) > 10 THEN 'has_password' 
      ELSE 'no_password' 
    END as auth_status
  FROM users
  ORDER BY role, login
`).all();

console.log('\n╔════════════════════════════════════════════════════╗');
console.log('║  USER ACCOUNTS STATUS                             ║');
console.log('╚════════════════════════════════════════════════════╝\n');

users.forEach(u => {
  const icon = u.auth_status === 'has_password' ? '✅' : '❌';
  console.log(`${icon} ${u.login.padEnd(25)} | role: ${u.role.padEnd(10)} | ${u.auth_status}`);
});

console.log('\n');
process.exit(0);
