const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { ApiClient } = require('@twurple/api');
const { AppTokenAuthProvider, exchangeCode, getTokenInfo } = require('@twurple/auth');

const authorizationStateLifetime = 10 * 60 * 1000;
const authorizationSuccessPage = fs.readFileSync(
	path.join(__dirname, '..', 'views', 'chatbot-auth-success.html'),
	'utf8',
);

function escapeHtml(value)
{
	return String(value).replace(/[&<>"']/g, character => ({
		'&': '&amp;',
		'<': '&lt;',
		'>': '&gt;',
		'"': '&quot;',
		"'": '&#39;',
	})[character]);
}

function renderAuthorizationSuccessPage(channel, profilePictureUrl, aboutUrl, statsUrl)
{
	const avatar = profilePictureUrl ? `<img class="avatar" src="${escapeHtml(profilePictureUrl)}" alt="HanasuAI Twitch profile picture">` : '<div class="avatar avatar-fallback" aria-label="HanasuAI">H</div>';
	return authorizationSuccessPage.replace('{{CHANNEL_LOGIN}}', escapeHtml(channel)).replace('{{AVATAR_MARKUP}}', avatar).replace('{{ABOUT_URL}}', escapeHtml(aboutUrl)).replace('{{STATS_URL}}', escapeHtml(statsUrl));
}

class ChatBotBadge {
	constructor(config, senderId, ircClient, logger, channelconfig, saveChannelConfig)
	{
		this.config = config;
		this.senderId = senderId;
		this.ircClient = ircClient;
		this.logger = logger;
		this.channelconfig = channelconfig;
		this.persistChannelConfig = saveChannelConfig;
		this.authorizationStates = new Map();
		this.broadcasterIds = new Map(Object.entries(channelconfig).filter(([, settings]) => settings.badgeAuthorization?.userId).map(([login, settings]) => [login, settings.badgeAuthorization.userId]));
		this.apiClient = new ApiClient({
			authProvider: new AppTokenAuthProvider(config.clientId, config.clientSecret),
		});
	}

	#saveChannelConfig() {
		if (!this.persistChannelConfig(this.channelconfig))
			throw new Error('Could not save channel configuration.');
	}

	createAuthorizationUrl(channel) 
	{
		const channelLogin = channel.replace(/^#/, '').toLowerCase();
		if (!/^[a-z0-9][a-z0-9_]{0,24}$/.test(channelLogin))
			throw new Error('Invalid Twitch channel login.');
		if (!this.config.broadcasterRedirectUri)
			throw new Error('Set TWITCH_BROADCASTER_REDIRECT_URI to the public OAuth callback URL first.');

		const redirectUri = new URL(this.config.broadcasterRedirectUri);
		if (redirectUri.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(redirectUri.hostname))
			throw new Error('The broadcaster OAuth callback must use HTTPS.');

		const now = Date.now();
		for (const [state, flow] of this.authorizationStates) 
		{
			if (flow.expiresAt <= now)
				this.authorizationStates.delete(state);
		}

		const state = crypto.randomBytes(32).toString('hex');
		this.authorizationStates.set(state, {
			channelLogin,
			expiresAt: now + authorizationStateLifetime,
		});

		const authorizationUrl = new URL('https://id.twitch.tv/oauth2/authorize');
		authorizationUrl.search = new URLSearchParams({
			client_id: this.config.clientId,
			redirect_uri: redirectUri.toString(),
			response_type: 'code',
			scope: 'channel:bot',
			state,
			force_verify: 'true',
		}).toString();
		return authorizationUrl.toString();
	}

	hasBadgeAuthorization(channel) 
	{
		const channelLogin = channel.replace(/^#/, '').toLowerCase();
		const grant = this.channelconfig[channelLogin]?.badgeAuthorization;
		return Boolean(grant && (grant.isModerator || grant.scope?.includes('channel:bot')));
	}

	updateModeratorStatus(channel, isModerator) 
	{
		const channelLogin = channel.replace(/^#/, '').toLowerCase();
		const channelSettings = this.channelconfig[channelLogin];
		if (!channelSettings)
			return;
		const existingGrant = channelSettings.badgeAuthorization;
		if (isModerator) 
		{
			channelSettings.badgeAuthorization = {
				...existingGrant,
				login: channelLogin,
				isModerator: true,
				authorizedAt: existingGrant?.authorizedAt || new Date().toISOString(),
			};
		}
		else if (existingGrant?.isModerator) 
		{
			if (existingGrant.scope?.includes('channel:bot'))
				channelSettings.badgeAuthorization = { ...existingGrant, isModerator: false };
			else 
			{
				channelSettings.badgeAuthorization = null;
				this.broadcasterIds.delete(channelLogin);
			}
		} 
		else 
		{
			return;
		}
		this.#saveChannelConfig();
	}

	startCallbackServer() 
	{
		if (!this.config.broadcasterRedirectUri)
			return;

		const redirectUri = new URL(this.config.broadcasterRedirectUri);
		this.server = http.createServer((request, response) => {
			this.#handleCallback(request, response, redirectUri).catch(error => {
				this.logger.error(`TWITCH BROADCASTER AUTH ERROR: ${error.message}`);
				if (!response.headersSent) 
				{
					response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
					response.end('Could not complete Twitch authorization. Check the bot logs.');
				}
			});
		});
		this.server.on('error', error => {
			this.logger.error(`TWITCH OAUTH CALLBACK ERROR: ${error.message}`);
		});
		this.server.listen(this.config.oauthPort, process.env.TWITCH_OAUTH_HOST || '0.0.0.0', () => {
			this.logger.log(`Twitch broadcaster OAuth callback listening on port ${this.config.oauthPort}.`);
		});
	}

	async #handleCallback(request, response, redirectUri) 
	{
		const callbackUrl = new URL(request.url || '/', redirectUri);
		if (request.method !== 'GET' || callbackUrl.pathname !== redirectUri.pathname) 
		{
			response.writeHead(404);
			response.end('Not found');
			return;
		}

		const state = callbackUrl.searchParams.get('state');
		const flow = state ? this.authorizationStates.get(state) : undefined;
		if (!flow || flow.expiresAt <= Date.now()) 
		{
			response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end('This authorization request is invalid or expired. Run !hanasuauth again.');
			return;
		}
		this.authorizationStates.delete(state);

		const oauthError = callbackUrl.searchParams.get('error');
		if (oauthError) 
		{
			response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end(`Twitch authorization was not completed: ${oauthError}`);
			return;
		}

		const code = callbackUrl.searchParams.get('code');
		if (!code) 
		{
			response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end('Twitch did not return an authorization code. Run !hanasuauth again.');
			return;
		}

		const token = await exchangeCode(
			this.config.clientId,
			this.config.clientSecret,
			code,
			redirectUri.toString(),
		);
		const tokenInfo = await getTokenInfo(token.accessToken);
		if (tokenInfo.userName?.toLowerCase() !== flow.channelLogin)
		{
			response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
			response.end(`Please authorize as the broadcaster ${flow.channelLogin}.`);
			return;
		}
		if (!token.scope?.includes('channel:bot'))
			throw new Error('Twitch did not grant the required channel:bot scope.');

		this.channelconfig[flow.channelLogin].badgeAuthorization = {
			userId: tokenInfo.userId,
			login: flow.channelLogin,
			scope: token.scope,
			authorizedAt: new Date().toISOString(),
		};

		this.#saveChannelConfig();
		this.broadcasterIds.set(flow.channelLogin, tokenInfo.userId);

		let profilePictureUrl;
		try
		{
			const botUser = await this.apiClient.users.getUserById(this.senderId);
			profilePictureUrl = botUser?.profilePictureUrl;
		}
		catch (error)
		{
			this.logger.error(`TWITCH PROFILE IMAGE LOOKUP FAILED: ${error.message}`);
		}

		response.writeHead(200, {
			'Content-Type': 'text/html; charset=utf-8',
			'Cache-Control': 'no-store',
			'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https://static-cdn.jtvnw.net; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
			'Referrer-Policy': 'no-referrer',
			'X-Content-Type-Options': 'nosniff',
		});
		response.end(renderAuthorizationSuccessPage(flow.channelLogin, profilePictureUrl, this.config.aboutUrl, this.config.statsUrl));
		this.logger.log(`CHAT BADGE AUTHORIZED for ${flow.channelLogin}`);
	}

	async sendMessage(channel, message) 
	{
		const channelLogin = channel.replace(/^#/, '').toLowerCase();
		if (!this.hasBadgeAuthorization(channelLogin))
			return this.ircClient.say(`#${channelLogin}`, message);

		const broadcasterId = await this.#getBroadcasterId(channelLogin);
		const messages = splitMessage(message, 500);
		for (const part of messages) 
		{
			try 
			{
				await this.apiClient.chat.sendChatMessageAsApp(
					this.senderId,
					broadcasterId,
					part,
					{ forSourceOnly: true },
				);
			} 
			catch (error) 
			{
				if (error.statusCode !== 401 && error.statusCode !== 403)
					throw error;
				this.logger.error(`CHAT BADGE SEND NOT AUTHORIZED for ${channelLogin}; falling back to IRC: ${error.message}`);
				this.removeGrant(channelLogin);
				await this.ircClient.say(`#${channelLogin}`, part);
			}
		}
	}

	async #getBroadcasterId(channelLogin) 
	{
		const cachedId = this.broadcasterIds.get(channelLogin);
		if (cachedId)
			return cachedId;

		const broadcaster = await this.apiClient.users.getUserByName(channelLogin);

		if (!broadcaster)
			throw new Error(`Could not find Twitch channel ${channelLogin}.`);

		this.broadcasterIds.set(channelLogin, broadcaster.id);
		return broadcaster.id;
	}

	removeGrant(channel) 
	{
		const channelLogin = channel.replace(/^#/, '').toLowerCase();
		const channelSettings = this.channelconfig[channelLogin];
		if (!channelSettings?.badgeAuthorization)
			return;

		channelSettings.badgeAuthorization = null;
		this.broadcasterIds.delete(channelLogin);
		this.#saveChannelConfig();
	}
}

function splitMessage(text, maxLength) 
{
	if (text.length <= maxLength)
		return [text];

	const trimmedText = text.trim();
	const messages = [];
	let startIndex = 0;

	while (startIndex < trimmedText.length) 
	{
		let endIndex = Math.min(startIndex + maxLength, trimmedText.length);
		let spaceIndex = trimmedText.lastIndexOf(' ', endIndex);
		if (spaceIndex <= startIndex)
			spaceIndex = endIndex;

		const part = trimmedText.slice(startIndex, spaceIndex).trim();
		if (part)
			messages.push(part);
		
		startIndex = spaceIndex + (trimmedText[spaceIndex] === ' ' ? 1 : 0);
	}
	return messages;
}

module.exports = ChatBotBadge;