import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, PoolClient, QueryResultRow } from 'pg';
import { principalContext } from './principal-context';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;
  readonly authoring: boolean;
  private readonly logger = new Logger(DatabaseService.name);

  constructor(config: ConfigService) {
    this.authoring = config.get<string>('DB_ACCESS_MODE') === 'authoring';
    this.pool = new Pool({
      connectionString: config.getOrThrow<string>('DATABASE_URL'),
      max: 5, connectionTimeoutMillis: 3000, query_timeout: 3000, idleTimeoutMillis: 10000,
    });
    this.pool.on('error', () => this.logger.warn('Idle PostgreSQL connection interrupted'));
  }

  query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) {
    return this.authoring ? this.transaction(client => client.query<T>(sql, values)) : this.pool.query<T>(sql, values);
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (this.authoring) await client.query("SELECT set_config('app.auth_subject',$1,true)", [principalContext.getStore() ?? '']);
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<void> {
    if (!this.authoring) { await this.query('SELECT 1'); return; }
    // Read metadata only. Refuse readiness if the role or bundle is absent,
    // unrestricted, inherited, or has capabilities outside local authoring.
    const result = await this.query<{ ready: boolean }>(`
      SELECT current_user='wa_runtime' AND EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls
          AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolinherit
      ) AND NOT EXISTS (
        SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)
      ) AND (SELECT count(*) FROM pg_policies WHERE schemaname='app')=11
      AND (SELECT count(*) FROM pg_policies WHERE schemaname='app'
        AND roles=ARRAY['wa_runtime'::name]
        AND policyname IN ('authoring_user_read','authoring_user_insert','authoring_user_update',
          'authoring_membership_read','authoring_business_read','authoring_flow_read','authoring_flow_insert',
          'authoring_flow_update','authoring_version_read','authoring_version_insert','authoring_commercial_insert'))=11
      AND NOT EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='app'
          AND c.relkind='r' AND (
            pg_has_role(c.relowner,'USAGE') OR has_table_privilege(c.oid,'DELETE,TRUNCATE,TRIGGER,REFERENCES')
            OR (c.relname<>'schema_migrations' AND NOT c.relrowsecurity)
            OR (c.relname NOT IN ('users','memberships','businesses','flows','flow_versions','commercial_requests')
              AND has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
          )
      ) AND NOT has_schema_privilege('app','CREATE')
      AND NOT has_schema_privilege('public','CREATE')
      AND NOT has_database_privilege(current_database(),'CREATE')
      AND NOT has_any_column_privilege('app.memberships','INSERT,UPDATE,REFERENCES')
      AND NOT has_any_column_privilege('app.businesses','INSERT,UPDATE,REFERENCES')
      AND NOT has_any_column_privilege('app.commercial_requests','SELECT,UPDATE,REFERENCES')
      AND NOT has_any_column_privilege('app.flow_versions','UPDATE,REFERENCES')
      AND NOT has_column_privilege('app.users','auth_user_id','UPDATE')
      AND NOT has_column_privilege('app.users','id','UPDATE')
      AND NOT has_column_privilege('app.flows','business_id','UPDATE')
      AND NOT has_column_privilege('app.flows','id','UPDATE')
      AND NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='app' AND p.proname NOT IN ('authoring_subject','authoring_member','authoring_create_business')
          AND has_function_privilege(p.oid,'EXECUTE')
      ) AND has_function_privilege('app.authoring_create_business(text)','EXECUTE') AS ready
    `);
    if (!result.rows[0]?.ready) throw new Error('Restricted authoring database policies are not ready');
  }
  async onModuleInit(): Promise<void> { await this.ping(); }
  async onModuleDestroy(): Promise<void> { await this.pool.end(); }
}
