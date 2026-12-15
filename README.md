# HanasuAI Chatbot for Twitch
[HanasuAI](https://www.twitch.tv/hanasuai/about) is a bot for translating text messages using the deepl API. The bot automatically detects the language of the message and translates it into the language specified with the command. 
HanasuAI also has an auto-translating function. The bot translates every message into Japanese or English, depending on what language was used in the message.

[![Twurple](https://img.shields.io/badge/Twitch%20chat-Twurple-9146FF)](https://twurple.js.org/)

Install NodeJS
-------------
* Install Node.js 26 or newer
* Download this repository 
* Copy `config/example_config.js` to `config/config.js` and `config/example_channelconfig.json` to `config/channelconfig.json`
* Set `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET` in the environment
* Set the Twitch bot login in `config/config.js` and register `http://localhost:3000` as the bot-token redirect URI in the Twitch Developer Console
* Run `npm install`, then run `npm run auth` and open the authorization URL printed in the terminal
* After authorizing the bot account, the local callback writes `config/twitch-tokens.json`; then run `npm start`

`npm run auth` requests `chat:read`, `chat:edit`, `user:write:chat`, and `user:bot`. It temporarily listens on `http://localhost:3000` and handles the Twitch redirect. Keep the terminal running until the browser confirms authorization. The bot persists refreshed token data in this file; keep it private and out of version control.

The authorization success page links are configured with `TwitchConfig.aboutUrl` and `TwitchConfig.statsUrl`. Override them with `TWITCH_BOT_ABOUT_URL` and `TWITCH_BOT_STATS_URL` if needed.

Install Docker
-------------
* Download / Copy the docker-compose.yml into a folder if your choice *recommended* 
* Create or copy the `config` folder into the same folder as the docker-compose.yml; it must contain `config/config.js` and `config/channelconfig.json`
* Set `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, and `TWITCH_BROADCASTER_REDIRECT_URI` in the Compose `.env` file
* Register the exact `TWITCH_BROADCASTER_REDIRECT_URI` in the Twitch Developer Console and configure your HTTPS reverse proxy to route its path to `http://127.0.0.1:3001`
* Use the same client credentials locally and run `npm run auth` to create `config/twitch-tokens.json`; Compose mounts the whole folder into the container
* Edit `config/config.js` and set the Twitch bot login there
* Run `docker compose up -d`

Chat Bot Badge
--------------
HanasuAI sends ordinary messages through Twitch's Helix Chat API when possible, which allows the Chat Bot Badge to appear. The bot account must authorize `user:write:chat` and `user:bot`, and the broadcaster must authorize `channel:bot` for each channel. If HanasuAI is already a moderator, Twurple's IRC `USERSTATE` tag detects that automatically; no moderator argument or additional OAuth scope is needed.

After HanasuAI has joined a channel, the broadcaster can type `!hanasuauth` there and open the authorization link HanasuAI posts. They must be logged into the Twitch account that owns that channel and approve the request. The callback must reach the running bot through the configured HTTPS reverse proxy. Badge authorization and moderator status are stored in that channel's `badgeAuthorization` entry in `channelconfig.json`. HanasuAI sends through Helix only for channels with a recorded broadcaster grant or a moderator status observed from `USERSTATE`; all other channels go directly through IRC without an API attempt. If Twitch rejects a recorded grant, HanasuAI clears it and falls back to IRC. Those fallback messages do not receive the badge. `/me` translations also remain IRC actions and do not receive the badge.

For a local run, set `TWITCH_BROADCASTER_REDIRECT_URI=http://localhost:3001/oauth/twitch/callback` and register that exact URI in the Twitch Developer Console. To revoke consent, the broadcaster can remove HanasuAI from their Twitch Connections settings; badge sends will fall back to IRC until they authorize it again with `!hanasuauth`.

Commands List
-------------

### Supported Languages ###
Set supportet languages in the `config.js` file. 
Edit the `languageMappings` Object.
The key is the command that HanasuAI understands.
The value is the language code for the deepl API.

Example: 
```js 
const languageMappings = {
	'jp': 'JA',
}; 
```
The Command for the Twitch chat would be !jp for translation into JA (Japanese).

### User ###

Command | Cescription | Usage
----------------|--------------|-------
`!stats` | Send the number of translations of the channel | `!stats`
`!jstats` | Send the number of translations of the channel in Japanese| `!jstats`
`!statsg` | Send the number of translations across all channel | `!statsg`
`!jstatsg` | Send the number of translations across all channel in Japanese | `!jstatsg`
`!infoen` | shows a "how to use" message in English | `!infoen`
`!infojp` | shows a "how to use" message in Japanese | `!infojp`
`!language` | shows a list of supported languages | `!language`

### Mods ###
Command | Description | Usage
----------------|--------------|-------
`!hanasu` | A command to check if the bot is running + shows uptime | `!hanasu`
`!ignoreuser` | adds or removes a user from the ignore list. The user can't use the bot anymore. | `!ignoreuser <username>`  
`!banword` | adds or removes a word that will not be translated anymore | `!banword <word>`
`!autouser` | enabled autotranslation for a specific user | `!autouser <name> <lang>`
`!automode` | enables or disables the auto-translation feature | `!automode`

### Streamer ###
Command | Description | Usage
----------------|--------------|-------
`!defaultlanguage` | changes the language autotranslate will translate into | `!defaultlanguage eng` 
`!it` | enables or disables the use of the /me command on twitch. Disables the ChatBot badge when enabled! | `!it`
`!hanasuauth` | authorizes badge-enabled messages when HanasuAI is not already a channel moderator | `!hanasuauth`

### Botowner ###
Command | Description | Usage
----------------|--------------|-------
`!shutdown` | Shutdown the bot | `!shutdown`
`!api`	| Sends Deepl API usage to chat | `!api`
`!broadcast` | Sends a message to every channel that uses HanasuAI | `!broadcast <text>`
`!joinchannel` | Activates the bot on a twitch channel aka joins it | `!joinchannel <channelname>`
`!removechannel` | Removes the bot from a twitch channel | `!removechannel <channelname>`
`!settranslator` | changed the translator for the current channel | `!settranslator azure|deepl`


Help 
-------------
* I get the message: "error: No response from Twitch."

If the bot cannot authenticate, check the Twitch client credentials, bot login, OAuth token scopes, and refresh-token file. Also verify the channel names in `channelconfig.json`.

List of requirements
-------------
* [Twurple](https://twurple.js.org/)
* [Deepl API](https://www.deepl.com/pro?cta=header-prices/)
* [Microsoft Azure](https://azure.microsoft.com/en-us/products/ai-services/ai-translator)
* [node-schedule](https://github.com/node-schedule/node-schedule)
* [axios](https://github.com/axios/axios) 
* fs
* process
* nodejs
    
