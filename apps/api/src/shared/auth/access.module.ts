import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { PrincipalInterceptor } from './principal.interceptor';
import { AccessGuard } from './access.guard';
import { RateLimitService } from './rate-limit.service';
import { SupabaseAuthGateway } from './supabase-auth.gateway';

@Module({
  providers: [RateLimitService, SupabaseAuthGateway, { provide: APP_GUARD, useClass: AccessGuard }, { provide: APP_INTERCEPTOR, useClass: PrincipalInterceptor }],
  exports: [RateLimitService, SupabaseAuthGateway],
})
export class AccessModule {}
