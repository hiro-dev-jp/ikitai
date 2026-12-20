import { handleApi } from '../../server/router';
import type { Env } from '../../server/env';

// /api/* をすべてここで受け、server/router.ts で振り分ける
export const onRequest: PagesFunction<Env> = (ctx) => handleApi(ctx.request, ctx.env);
