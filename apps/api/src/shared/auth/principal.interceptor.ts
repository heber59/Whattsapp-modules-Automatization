import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { principalContext } from '../database/principal-context';
import type { AccessRequest } from './auth.types';

@Injectable()
export class PrincipalInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const subject = context.switchToHttp().getRequest<AccessRequest>().user?.subject ?? null;
    // Nest observables are lazy: scope the subscription, not merely creation.
    return new Observable(subscriber => principalContext.run(subject, () => next.handle().subscribe(subscriber)));
  }
}
