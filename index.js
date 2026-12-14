const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/【entity-baileys¦canonical_name=Baileys】');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

const OWNER_NUMBER = '628xxx'; // GANTI NOMOR LU, contoh: 628123456789
const BOT_NAME = 'FlappyBot';

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('session');
    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: true,
        browser: ['FlappyBot', 'Chrome', '1.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
            console.log('SCAN QR INI DI WA LU:');
            qrcode.generate(qr, { small: true });
        }
        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('Koneksi putus, reconnect...', shouldReconnect);
            if (shouldReconnect) startBot();
        }
        if (connection === 'open') console.log('✅ FlappyBot CONNECTED!');
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        const isGroup = from.endsWith('@g.us');
        const sender = msg.key.participant || from;
        const senderNumber = sender.split('@')[0];
        const isOwner = senderNumber === OWNER_NUMBER;

        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || msg.message.imageMessage?.caption || msg.message.videoMessage?.caption || '';
        const cmd = text.trim().toLowerCase();

        // === .MENU - UDAH LURUS ===
        if (cmd === '.menu') {
            const date = new Date().toLocaleDateString('id-ID');
            const menuText = `
╭───「 FLAPPYBOT 」───
│
│ Selamat Sore,
│ Ini bot milik rell,
│ Dilarang nambahin bot
│ tanpa izin owner
│
│ _User:_ Rell
│ _Status:_ ${isOwner ? 'Owner' : 'User'}
│ _Date:_ ${date}
│
├───「 MAIN 」───
│ .ping
│ .owner
│ .menu
│
├───「 CONVERT 」───
│ .sticker
│ .toimg
│ .tomp3
│
├───「 TOOLS 」───
│ .rvo
│ .swgc
│ .sider
│
├───「 SEARCH 」───
│ .google
│ .ytsearch
│ .pinterest
│
├───「 DOWNLOADER 」───
│ .tt
│ .yt
│
├───「 GAME 」───
│ .tebakgambar
│ .tebakkata
│ .slot
│
├───「 ECONOMY 」───
│ .saldo
│ .daily
│ .transfer
│
├───「 BAILEYS 」───
│ .tagall
│ .hidetag
│
├───「 RESPON 」───
│ .setwelcome
│ .setleave
│ .setrespon
│
├───「 GROUP 」───
│ .antilink
│ .antitagsw
│ .antivirtex
│ .antipromosi
│ .antisticker
│ .antiaudio
│ .antitoxic
│ .setwarn
│ .warn
│ .cekwarn
│ .delwarn
│ .resetwarn
│ .listwarn
│
├───「 OWNER 」───
│ .ban
│ .unban
│ .broadcast
│
╰───「 Powered by FlappyBot 」───
`;
            await sock.sendMessage(from, {
                text: menuText,
                contextInfo: {
                    externalAdReply: {
                        title: "FLAPPYBOT",
                        body: "Selamat Sore, Ini bot milik rell",
                        thumbnailUrl: "https://picsum.photos/300/300",
                        mediaType: 1
                    }
                }
            });
            return;
        }

        // === .PING ===
        if (cmd === '.ping') {
            await sock.sendMessage(from, { text: 'Pong! Bot aktif ✅' });
            return;
        }

        // === .OWNER ===
        if (cmd === '.owner') {
            if (!isOwner) {
                await sock.sendMessage(from, { text: 'lu bukan own' });
                return;
            }
            await sock.sendMessage(from, { text: `Owner: Rell\nNomor: ${OWNER_NUMBER}\nBot: ${BOT_NAME}` });
            return;
        }

        // === .TT - CONTOH ===
        if (cmd.startsWith('.tt ')) {
            await sock.sendMessage(from, { text: 'Lagi download TikTok... (fitur ini masih contoh, nanti kita sambungin API)' });
            return;
        }

        // === .YT - CONTOH ===
        if (cmd.startsWith('.yt ')) {
            await sock.sendMessage(from, { text: 'Lagi download YouTube... (fitur ini masih contoh, nanti kita sambungin API)' });
            return;
        }

        // === CEK OWNER UNTUK COMMAND OWNER ===
        if (cmd.startsWith('.ban') || cmd.startsWith('.broadcast')) {
            if (!isOwner) {
                await sock.sendMessage(from, { text: 'lu bukan own' });
                return;
            }
        }
    });
}

startBot();
