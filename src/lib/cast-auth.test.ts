import { describe, expect, it } from 'vitest';
import {
  buildSignedHhCastUrl,
  buildSignedProxyUrl,
  hhCastTokenSubject,
  publicRequestOrigin,
  signCastTarget,
  verifyCastToken,
  verifyProxyCastToken,
} from './cast-auth';
import { rewriteM3u8 } from './m3u8';

describe('cast-auth', () => {
  it('签发与校验精确目标 URL 的电视拉流令牌', () => {
    const target = 'https://cdn.example.com/a/index.m3u8?x=1';
    const signed = buildSignedProxyUrl('http://192.168.1.5:8081', target);
    const u = new URL(signed);
    expect(u.origin).toBe('http://192.168.1.5:8081');
    expect(verifyProxyCastToken(target, u.searchParams)).toBe(true);
    expect(verifyProxyCastToken(target + '2', u.searchParams)).toBe(false);
    expect(verifyProxyCastToken('https://evil.example.com/', u.searchParams)).toBe(false);
  });

  it('过期与篡改令牌拒绝', () => {
    const s = signCastTarget('proxy:https://a.example/x', -1000);
    expect(verifyCastToken('proxy:https://a.example/x', s.ct, s.exp)).toBe(false);
    expect(verifyCastToken('proxy:https://a.example/x', s.ct + 'x', Date.now() + 10000)).toBe(false);
  });

  it('HH 投屏地址生成服务端播放列表参数', () => {
    const url = buildSignedHhCastUrl('http://59.80.20.98:8081', '98191', '381896');
    const u = new URL(url);
    expect(u.searchParams.get('cast')).toBe('1');
    expect(verifyCastToken(hhCastTokenSubject('98191', '381896'), u.searchParams.get('ct'), u.searchParams.get('exp'))).toBe(true);
  });

  it('从反代头还原电视可达 Origin', () => {
    const req = new Request('http://localhost:8080/api/proxy', {
      headers: { host: '59.80.20.98:8081', 'x-forwarded-host': 'nas.local:8081', 'x-forwarded-proto': 'http' },
    });
    expect(publicRequestOrigin(req)).toBe('http://nas.local:8081');
  });
});

describe('rewriteM3u8 mapUri', () => {
  it('自定义 mapper 同时作用于分片和 URI 属性', () => {
    const text = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\nseg0.ts?auth_key=abc\n';
    const out = rewriteM3u8(text, 'https://cdn.example.com/vod/a/index.m3u8', 0, '', (abs) => `P(${abs})`);
    expect(out).toContain('URI="P(https://cdn.example.com/vod/a/key.bin)"');
    expect(out).toContain('P(https://cdn.example.com/vod/a/seg0.ts?auth_key=abc)');
  });
});
