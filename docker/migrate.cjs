const {spawnSync}=require('node:child_process');
const {Pool}=require('../node_modules/pg');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
(async()=>{
  const result=spawnSync(process.execPath,['dist/shared/database/migrate.js'],{stdio:'inherit'});
  if(result.status!==0)process.exit(result.status??1);
  const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:3000});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('wa:schema-migrations'))");
    await client.query(readFileSync(join(__dirname,'authoring-rls.sql'),'utf8'));
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error}
  finally{client.release();await pool.end()}
})().catch(()=>{console.error('Migration privilege setup failed');process.exitCode=1});