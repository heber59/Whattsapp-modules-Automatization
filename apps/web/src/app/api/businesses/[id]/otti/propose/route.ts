import type { NextRequest } from 'next/server';
import { otti } from '@/server/api-session';
type Context={params:Promise<{id:string}>};
export async function POST(request:NextRequest,context:Context){return otti(request,(await context.params).id);}
