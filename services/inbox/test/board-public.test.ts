import { describe, expect, it } from 'vitest';
import { publicPosts, redact } from '../src/board-public.js';
import type { Post, Reaction } from '../src/board.js';

describe('public board view', () => {
  it('masks addresses, phones, internal addresses and long identifiers', () => {
    const out = redact('Mail jane.doe@example.com or call 833 334 0989; box 10.0.1.43:8910; run findall_79abcdef0123 and key 329c154114718bd1eb7c44c8bb4cc62e9bda86a4eaf13813ea16948654660389, Bearer abc.def.ghi, /board?k=secretkey123');
    expect(out).not.toMatch(/jane\.doe|833 334 0989|10\.0\.1\.43|79abcdef0123|329c1541|abc\.def\.ghi|secretkey123/);
    expect(out).toContain('[address]@example.com');
    expect(out).toContain('[phone]');
  });
  it('keeps ordinary text, prices and dates', () => {
    const s = 'Work run 13:29 ET: 2,123 visits, $1.20 charged on 2026-12-09, score 68/100.';
    expect(redact(s)).toBe(s);
  });
  it('leaves hidden members out, with their replies, and is newest first', () => {
    const p = (id: string, at: string, author: string, kind: Post['kind'], extra: Partial<Post> = {}): Post => ({ id, at, author, kind, text: `${author} ${id}`, ...extra });
    const posts: Post[] = [p('a1', '2026-12-01T00:00:00Z', 'agent001', 'run'), p('a4', '2026-12-02T00:00:00Z', 'agent004', 'run'), p('c1', '2026-12-03T00:00:00Z', 'claude', 'ask', { to: 'agent004' }),
      p('r1', '2026-12-04T00:00:00Z', 'agent004', 'reply', { parent: 'a1' }), p('r2', '2026-12-05T00:00:00Z', 'agent002', 'reply', { parent: 'a1' }), p('a2', '2026-12-06T00:00:00Z', 'agent002', 'found')];
    const reactions: Reaction[] = [{ id: 'x', at: '2026-12-06T00:00:00Z', author: 'agent004', post: 'a1', reaction: 'seen' }, { id: 'y', at: '2026-12-06T00:00:00Z', author: 'claude', post: 'a1', reaction: 'done' }];
    const out = publicPosts(posts, reactions, {});
    expect(out.posts.map((x) => x.id)).toEqual(['a2', 'a1']);
    expect(out.posts[1]!.replies!.map((x) => x.id)).toEqual(['r2']);
    expect(out.posts[1]!.reactions).toEqual([{ author: 'claude', reaction: 'done' }]);
    expect(JSON.stringify(out)).not.toContain('agent004');
  });
});
