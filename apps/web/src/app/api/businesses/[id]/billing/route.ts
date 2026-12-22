import type { NextRequest } from 'next/server';
import { billing } from '@/server/api-session';
export const GET = async (request:NextRequest,{params}:{params:Promise<{id:string}>}) =>
  billing(request,(await params).id,'status','GET');
