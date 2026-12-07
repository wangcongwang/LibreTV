import { NextResponse } from 'next/server';
import { isPasswordConfigured, sessionFromCookieHeader } from './auth';

/** API Route 共享守卫：未配置密码时开放访问，配置了密码则要求登录 */
export function guardRequest(req: Request): NextResponse | null {
  // 本机部署可不设 PASSWORD：所有接口直接开放，不再要求管理员先配置密码
  if (!isPasswordConfigured()) return null;
  if (!sessionFromCookieHeader(req.headers.get('cookie'))) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }
  return null;
}

export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}
