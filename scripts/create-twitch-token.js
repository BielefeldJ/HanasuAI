const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { exchangeCode } = require('@twurple/auth');
const { TwitchConfig } = require('../config/config.js');


//This is used to create a Twitch token file for the first setup. Tokenfile needs to be provided to prod later.
function createTokenFile() 
{
	const clientId = process.env.TWITCH_CLIENT_ID || TwitchConfig.clientId;
	const clientSecret = process.env.TWITCH_CLIENT_SECRET || TwitchConfig.clientSecret;
	const redirectUriText = process.env.TWITCH_REDIRECT_URI || 'http://localhost:3000';
	const tokenFile = path.resolve(process.env.TWITCH_TOKEN_FILE || TwitchConfig.tokenFile);
	if (!clientId || !clientSecret) 
		throw new Error('Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in the environment or TwitchConfig.');
	

	const redirectUri = new URL(redirectUriText);
	if (redirectUri.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(redirectUri.hostname)) 
		throw new Error('TWITCH_REDIRECT_URI must be a local HTTP URL, such as http://localhost:3000.');
	

	const state = crypto.randomBytes(32).toString('hex');
	const authorizationUrl = new URL('https://id.twitch.tv/oauth2/authorize');
	authorizationUrl.search = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUriText,
		response_type: 'code',
		scope: 'chat:read chat:edit user:write:chat user:bot',
		state,
	}).toString();

	const server = http.createServer(async (request, response) => {
		const callbackUrl = new URL(request.url || '/', redirectUri);
		if (request.method !== 'GET' || callbackUrl.pathname !== redirectUri.pathname) 
		{
			response.writeHead(404);
			response.end('Not found');
			return;
		}

		if (callbackUrl.searchParams.get('state') !== state) 
		{
			response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end('OAuth state check failed. Return to the terminal and retry.');
			return;
		}

		const oauthError = callbackUrl.searchParams.get('error');
		if (oauthError) 
		{
			response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end(`Twitch authorization failed: ${oauthError}`);
			server.close();
			return;
		}

		const code = callbackUrl.searchParams.get('code');
		if (!code) 
		{
			response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end('No authorization code was returned. Return to the terminal and retry.');
			return;
		}

		try 
		{
			const token = await exchangeCode(clientId, clientSecret, code, redirectUriText);
			fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
			fs.writeFileSync(tokenFile, JSON.stringify(token, null, 2), { mode: 0o600 });
			response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end('Twitch authorization succeeded. You can close this page.');
			console.log(`Saved Twitch token file to ${tokenFile}`);
		} catch (error) 
		{
			response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end('Could not exchange the authorization code. Check the terminal output.');
			console.error(`Could not create Twitch token file: ${error.message}`);
			process.exitCode = 1;
		} finally 
		{
			server.close();
		}
	});

	server.on('error', error => {
		console.error(`Could not start the local OAuth callback: ${error.message}`);
		process.exitCode = 1;
	});

	server.listen(Number(redirectUri.port) || 80, redirectUri.hostname, () => {
		console.log('Register this exact redirect URI in your Twitch app:', redirectUriText);
		console.log('Open this authorization URL in your browser:');
		console.log(authorizationUrl.toString());
	});
}

try 
{
	createTokenFile();
} 
catch (error) 
{
	console.error(`Could not create Twitch token file: ${error.message}`);
	process.exitCode = 1;
}