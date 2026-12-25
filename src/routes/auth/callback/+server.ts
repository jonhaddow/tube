import { redirect } from '@sveltejs/kit';
import { finishSignIn } from 'auth/google';
import { env } from 'cloudflare:workers';
import {
	SESSION_COOKIE,
	createSession,
	deleteSession,
	findAllowedUser,
	setSessionCookie
} from '#lib/server/auth.ts';
import { safeBack } from '#lib/server/forms.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const next = safeBack(cookies.get('oauth_next') ?? null);
	cookies.delete('oauth_next', { path: '/' });
	const result = await finishSignIn(cookies, url, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
	if (result.error) redirect(303, `/login?error=${result.error}`);

	const u = await findAllowedUser(locals.db, result.email);
	if (!u) {
		console.warn('Sign-in refused: not on the allowlist');
		redirect(303, '/login?error=not-allowed');
	}

	const oldToken = cookies.get(SESSION_COOKIE);
	if (oldToken) await deleteSession(locals.db, oldToken);
	console.log('Signed in user', u.id);
	const { token, expiresAt } = await createSession(locals.db, u.id);
	setSessionCookie(cookies, token, expiresAt);
	redirect(303, next);
};
