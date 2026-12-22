const {spawnSync}=require('node:child_process');
const {Pool}=require('../node_modules/pg');
(async()=>{
  const result=spawnSync(process.execPath,['dist/shared/database/migrate.js'],{stdio:'inherit'});
  if(result.status!==0)process.exit(result.status??1);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:3000});
  try{
    await pool.query("REVOKE ALL ON TABLE app.schema_migrations FROM wa_runtime");
  }finally{await pool.end()}
})().catch(()=>{console.error('Migration privilege setup failed');process.exitCode=1});