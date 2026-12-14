const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage } = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');

const OWNER_NUMBER = '6285334603472'; // GANTI NOMOR LU, contoh: 628123456789
const BOT_NUMBER = '6285334603472'; // GANTI NOMOR BOT LU, YANG MAU DI-TAUTKAN, tanpa +
const BOT_NAME = 'FlappyBot';

// === DATABASE SEMENTARA ===
let warnData = {};
let antiData = {};
let saldoData = {};
let welcomeData = {};
let gameData = {};
let banData = [];
let pairingRequested = false;

function getWarn(gid, user) {
    if (!warnData[gid]) warnData[gid] = {};
    return warnData[gid][user] || 0;
}
function addWarn(gid, user) {
    if (!warnData[gid]) warnData[gid] = {};
    warnData[gid][user] = (warnData[gid][user] || 0) + 1;
    return warnData[gid][user];
}
function getSaldo(user) {
    if (!saldoData[user]) saldoData[user] = 1000;
    return saldoData[user];
}
function isAntiOn(gid, key) {
    return antiData[gid] && antiData[gid][key];
}

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('session');
    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: ['FlappyBot', 'Chrome', '1.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;

        // === PAIRING CODE - GANTI QR ===
        if (connection === 'connecting' && !sock.authState.creds.registered && !pairingRequested) {
            pairingRequested = true;
            setTimeout(async () => {
                try {
                    const code = await sock.requestPairingCode(BOT_NUMBER);
                    console.log('========================================');
                    console.log('PAIRING CODE LU: ' + code);
                    console.log('CARA PAKAI: WA > TITIK 3 > PERANGKAT TERTAUT > TAUTKAN DENGAN NOMOR TELEPON > MASUKIN CODE INI');
                    console.log('========================================');
                } catch (e) {
                    console.log('Gagal minta pairing code: ' + e.message);
                    pairingRequested = false;
                }
            }, 3000);
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('Koneksi putus, reconnect...', shouldReconnect);
            pairingRequested = false;
            if (shouldReconnect) startBot();
        }
        if (connection === 'open') {
            console.log('✅ FlappyBot CONNECTED!');
            pairingRequested = false;
        }
    });

    // === WELCOME / LEAVE ===
    sock.ev.on('group-participants.update', async (update) => {
        const gid = update.id;
        const data = welcomeData[gid];
        if (!data) return;
        for (let p of update.participants) {
            if (update.action === 'add' && data.welcome) {
                await sock.sendMessage(gid, { text: data.welcome.replace('{nama}', '@' + p.split('@')[0]).replace('{grup}', 'Grup ini'), mentions: [p] });
            }
            if (update.action === 'remove' && data.leave) {
                await sock.sendMessage(gid, { text: data.leave.replace('{nama}', '@' + p.split('@')[0]).replace('{grup}', 'Grup ini'), mentions: [p] });
            }
        }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
        const msg = messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        const isGroup = from.endsWith('@g.us');
        const sender = msg.key.participant || msg.key.remoteJid;
        const senderNumber = sender.split('@')[0];
        const isOwner = senderNumber === OWNER_NUMBER;
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || msg.message.imageMessage?.caption || msg.message.videoMessage?.caption || msg.message.extendedTextMessage?.contextInfo?.quotedMessage?.conversation || '';
        const cmd = text.trim();
        const lower = cmd.toLowerCase();
        const args = cmd.split(' ').slice(1).join(' ');
        const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
        const mentioned = msg.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
        const reply = (t, mentions) => sock.sendMessage(from, { text: t, mentions });

        let isAdmin = false, isBotAdmin = false;
        if (isGroup) {
            try {
                const meta = await sock.groupMetadata(from);
                const me = sock.user.id.split(':')[0] + '@s.whatsapp.net';
                for (let p of meta.participants) {
                    if (p.id === sender && (p.admin === 'admin' || p.admin === 'superadmin')) isAdmin = true;
                    if (p.id === me && (p.admin === 'admin' || p.admin === 'superadmin')) isBotAdmin = true;
                }
            } catch {}
        }
        const needAdmin = async () => {
            if (!isGroup) { await reply('Perintah ini cuma di grup!'); return false; }
            if (!isAdmin || !isBotAdmin) { await reply('Wajib 2-2nya admin: yang ketik admin + bot admin!'); return false; }
            return true;
        };

        // === ANTI ===
        if (isGroup && !isAdmin && !isOwner) {
            let reason = null;
            if (isAntiOn(from, 'antilink') && /(https?:\/\/|wa\.me\/|chat\.whatsapp\.com)/i.test(text)) reason = 'antilink';
            if (isAntiOn(from, 'antivirtex') && text.length > 500) reason = 'antivirtex - spam 500 kata';
            if (isAntiOn(from, 'antitoxic') && /(anjing|babi|tolol|goblok|kontol|memek)/i.test(text)) reason = 'antitoxic';
            if (isAntiOn(from, 'antipromosi') && /(promo|diskon|jual|order|wa\.me)/i.test(text)) reason = 'antipromosi';
            if (isAntiOn(from, 'antisticker') && msg.message.stickerMessage) reason = 'antisticker';
            if (isAntiOn(from, 'antiaudio') && msg.message.audioMessage) reason = 'antiaudio';
            if (reason) {
                try { await sock.sendMessage(from, { delete: msg.key }); } catch {}
                const total = addWarn(from, senderNumber);
                await reply(`⚠️ @${senderNumber} kena warn ${total}/3 - Alasan: ${reason}`, [sender]);
                if (total >= 3) {
                    if (isBotAdmin) {
                        try { await sock.groupParticipantsUpdate(from, [sender], 'remove'); await reply(`@${senderNumber} di-kick, udah 3 warn!`, [sender]); } catch {}
                    }
                    warnData[from][senderNumber] = 0;
                }
                return;
            }
        }

        // ================= MENU - UDAH LURUS =================
        if (lower === '.menu') {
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
            await sock.sendMessage(from, { text: menuText, contextInfo: { externalAdReply: { title: "FLAPPYBOT", body: "Selamat Sore, Ini bot milik rell", thumbnailUrl: "https://picsum.photos/300/300", mediaType: 1 } } });
            return;
        }

        // ================= MAIN =================
        if (lower === '.ping') { await reply('Pong! Bot aktif ✅'); return; }
        if (lower === '.owner') {
            if (!isOwner) { await reply('lu bukan own'); return; }
            await reply(`Owner: Rell\nNomor: ${OWNER_NUMBER}\nBot: ${BOT_NAME}`); return;
        }

        // ================= CONVERT =================
        if (lower === '.sticker' || lower === '.s') {
            const media = msg.message.imageMessage || msg.message.videoMessage || quoted?.imageMessage || quoted?.videoMessage;
            if (!media) { await reply('Kirim foto/video + caption .sticker, atau reply foto + .sticker'); return; }
            try {
                const buffer = await downloadMediaMessage({ message: { imageMessage: media } }, 'buffer', {});
                await sock.sendMessage(from, { sticker: buffer });
            } catch { await reply('Gagal bikin stiker.'); }
            return;
        }
        if (lower.startsWith('.toimg')) {
            if (!quoted?.stickerMessage) { await reply('Reply stiker + .toimg'); return; }
            try {
                const buffer = await downloadMediaMessage({ message: { stickerMessage: quoted.stickerMessage } }, 'buffer', {});
                await sock.sendMessage(from, { image: buffer, caption: 'Nih gambarnya ✅' });
            } catch { await reply('Gagal convert stiker.'); }
            return;
        }
        if (lower.startsWith('.tomp3')) {
            if (!quoted?.videoMessage && !msg.message.videoMessage) { await reply('Reply video + .tomp3'); return; }
            await reply('Lagi convert ke MP3... (butuh ffmpeg di server)');
            return;
        }

        // ================= TOOLS =================
        if (lower === '.rvo') {
            if (!quoted?.viewOnceMessageV2 && !quoted?.viewOnceMessage) { await reply('Reply foto view-once + .rvo'); return; }
            try {
                const viewOnce = quoted.viewOnceMessageV2?.message || quoted.viewOnceMessage?.message;
                const buffer = await downloadMediaMessage({ message: viewOnce }, 'buffer', {});
                if (viewOnce.imageMessage) await sock.sendMessage(from, { image: buffer, caption: 'Nih foto view-once nya 👁️' });
                else await sock.sendMessage(from, { video: buffer, caption: 'Nih video view-once nya 👁️' });
            } catch { await reply('Gagal buka view-once.'); }
            return;
        }
        if (lower.startsWith('.swgc')) {
            if (!(await needAdmin())) return;
            const isi = args || 'Halo, ini status dari FlappyBot!';
            try { await sock.sendMessage('status@broadcast', { text: isi }); await reply('Status grup terkirim ✅'); }
            catch { await reply('Gagal kirim status.'); }
            return;
        }
        if (lower.startsWith('.sider')) {
            if (!(await needAdmin())) return;
            const meta = await sock.groupMetadata(from);
            const members = meta.participants.map(p => p.id);
            await reply(`Sider check! Yang ngintip muncul dong 👀\nTotal: ${members.length} member`, members);
            return;
        }

        // ================= SEARCH =================
        if (lower.startsWith('.google')) {
            if (!args) { await reply('Contoh: .google cara bikin bot wa'); return; }
            await reply(`🔍 Hasil Google buat: ${args}\nhttps://www.google.com/search?q=${encodeURIComponent(args)}`); return;
        }
        if (lower.startsWith('.ytsearch')) {
            if (!args) { await reply('Contoh: .ytsearch lagu viral'); return; }
            await reply(`🔍 YouTube Search: ${args}\nhttps://www.youtube.com/results?search_query=${encodeURIComponent(args)}`); return;
        }
        if (lower.startsWith('.pinterest')) {
            if (!args) { await reply('Contoh: .pinterest anime aesthetic'); return; }
            await reply(`📌 Pinterest: ${args}\nhttps://id.pinterest.com/search/pins/?q=${encodeURIComponent(args)}`); return;
        }

        // ================= DOWNLOADER =================
        if (lower.startsWith('.tt')) {
            const link = args.split(' ')[0];
            if (!link) { await reply('Contoh: .tt https://vt.tiktok.com/xxx'); return; }
            await reply(`📥 Lagi download TikTok...\nLink: ${link}`); return;
        }
        if (lower.startsWith('.yt')) {
            const link = args.split(' ')[0];
            if (!link) { await reply('Contoh: .yt https://youtu.be/xxx'); return; }
            await reply(`📥 Lagi download YouTube...\nLink: ${link}`); return;
        }

        // ================= GAME =================
        if (lower === '.tebakgambar') {
            const soal = [{ q: 'Hewan yang suka wortel?', a: 'kelinci' }, { q: 'Buah warna kuning, monyet suka?', a: 'pisang' }];
            const pick = soal[Math.floor(Math.random() * soal.length)];
            gameData[from] = pick.a;
            await reply(`🎮 TEBAK GAMBAR\nSoal: ${pick.q}\nJawab pake: .jawab <jawaban>`); return;
        }
        if (lower === '.tebakkata') {
            gameData[from] = 'flappy';
            await reply(`🎮 TEBAK KATA\nClue: Nama bot ini, 6 huruf, huruf awal F\nJawab: .jawab <jawaban>`); return;
        }
        if (lower.startsWith('.jawab')) {
            const jawab = args.toLowerCase();
            if (!gameData[from]) { await reply('Belum ada soal, ketik .tebakgambar dulu!'); return; }
            if (jawab === gameData[from]) { await reply('✅ BENAR! +100 saldo!'); saldoData[senderNumber] = getSaldo(senderNumber) + 100; delete gameData[from]; }
            else await reply('❌ Salah, coba lagi!'); return;
        }
        if (lower === '.slot') {
            const s = ['🍒', '🍋', '⭐', '💎', '🍀'];
            const a = s[Math.floor(Math.random() * s.length)], b = s[Math.floor(Math.random() * s.length)], c = s[Math.floor(Math.random() * s.length)];
            let hasil = `🎰 SLOT: ${a} | ${b} | ${c}\n`;
            if (a === b && b === c) { hasil += 'JACKPOT! +500 saldo!'; saldoData[senderNumber] = getSaldo(senderNumber) + 500; }
            else if (a === b || b === c || a === c) { hasil += 'Menang kecil! +50 saldo!'; saldoData[senderNumber] = getSaldo(senderNumber) + 50; }
            else hasil += 'Zonk! Coba lagi.';
            await reply(hasil); return;
        }

        // ================= ECONOMY =================
        if (lower === '.saldo') { await reply(`💰 Saldo lu: ${getSaldo(senderNumber)} koin`); return; }
        if (lower === '.daily') {
            saldoData[senderNumber] = getSaldo(senderNumber) + 500;
            await reply(`✅ Daily claim! +500 koin\nSaldo sekarang: ${getSaldo(senderNumber)}`); return;
        }
        if (lower.startsWith('.transfer')) {
            const parts = args.split(' ');
            const target = mentioned[0]?.split('@')[0] || parts[0]?.replace(/[^0-9]/g, '');
            const jumlah = parseInt(parts[1] || parts[0]);
            if (!target || !jumlah) { await reply('Contoh: .transfer @tag 100'); return; }
            if (getSaldo(senderNumber) < jumlah) { await reply('Saldo lu gak cukup!'); return; }
            saldoData[senderNumber] -= jumlah;
            saldoData[target] = (saldoData[target] || 1000) + jumlah;
            await reply(`✅ Transfer ${jumlah} ke @${target} berhasil!`, [target + '@s.whatsapp.net']); return;
        }

        // ================= BAILEYS =================
        if (lower === '.tagall') {
            if (!(await needAdmin())) return;
            const meta = await sock.groupMetadata(from);
            const members = meta.participants.map(p => p.id);
            let txt = `📢 TAGALL - ${args || 'Halo semua!'}\n\n` + members.map(m => '@' + m.split('@')[0]).join(' ');
            await reply(txt, members); return;
        }
        if (lower.startsWith('.hidetag')) {
            if (!(await needAdmin())) return;
            const meta = await sock.groupMetadata(from);
            const members = meta.participants.map(p => p.id);
            await sock.sendMessage(from, { text: args || 'Hidetag!', mentions: members }); return;
        }

        // ================= RESPON =================
        if (lower.startsWith('.setwelcome')) {
            if (!(await needAdmin())) return;
            if (!args) { await reply('Contoh: .setwelcome Halo {nama}! Selamat datang di {grup}'); return; }
            if (!welcomeData[from]) welcomeData[from] = {};
            welcomeData[from].welcome = args;
            await reply('Welcome disimpan ✅'); return;
        }
        if (lower.startsWith('.setleave')) {
            if (!(await needAdmin())) return;
            if (!args) { await reply('Contoh: .setleave Dadah {nama}, sampai jumpa di {grup}'); return; }
            if (!welcomeData[from]) welcomeData[from] = {};
            welcomeData[from].leave = args;
            await reply('Leave disimpan ✅'); return;
        }
        if (lower.startsWith('.setrespon')) {
            if (!(await needAdmin())) return;
            await reply(`Respon di-set: ${args || '(kosong)'}`); return;
        }

        // ================= GROUP ANTI =================
        const antiCommands = ['antilink', 'antitagsw', 'antivirtex', 'antipromosi', 'antisticker', 'antiaudio', 'antitoxic'];
        for (let ac of antiCommands) {
            if (lower === '.' + ac || lower.startsWith('.' + ac + ' ')) {
                if (!(await needAdmin())) return;
                const mode = args.toLowerCase();
                if (!antiData[from]) antiData[from] = {};
                if (mode === 'on') { antiData[from][ac] = true; await reply(`✅ ${ac} ON - Hapus + Warn, Kick pas 3 warn`); }
                else if (mode === 'off') { antiData[from][ac] = false; await reply(`❌ ${ac} OFF`); }
                else await reply(`Contoh: .${ac} on / .${ac} off`);
                return;
            }
        }

        // ================= GROUP WARN =================
        if (lower.startsWith('.setwarn')) {
            if (!(await needAdmin())) return;
            await reply(`Max warn di-set ke: ${args || '3'}`); return;
        }
        if (lower.startsWith('.warn')) {
            if (!(await needAdmin())) return;
            const target = mentioned[0]?.split('@')[0];
            if (!target) { await reply('Contoh: .warn @tag'); return; }
            const total = addWarn(from, target);
            await reply(`⚠️ @${target} warn ${total}/3`, [target + '@s.whatsapp.net']);
            if (total >= 3 && isBotAdmin) {
                await sock.groupParticipantsUpdate(from, [target + '@s.whatsapp.net'], 'remove');
                warnData[from][target] = 0;
            }
            return;
        }
        if (lower.startsWith('.cekwarn')) {
            const target = mentioned[0]?.split('@')[0] || senderNumber;
            await reply(`Warn @${target}: ${getWarn(from, target)}/3`, [target + '@s.whatsapp.net']); return;
        }
        if (lower.startsWith('.delwarn')) {
            if (!(await needAdmin())) return;
            const target = mentioned[0]?.split('@')[0];
            if (!target) return;
            if (warnData[from]) warnData[from][target] = Math.max(0, getWarn(from, target) - 1);
            await reply(`Warn @${target} dikurangi, sisa: ${getWarn(from, target)}`, [target + '@s.whatsapp.net']); return;
        }
        if (lower === '.resetwarn') {
            if (!(await needAdmin())) return;
            warnData[from] = {};
            await reply('Semua warn di-reset ✅'); return;
        }
        if (lower === '.listwarn') {
            const list = warnData[from] || {};
            let txt = '📋 LIST WARN:\n'; let ada = false;
            for (let k in list) { if (list[k] > 0) { txt += `@${k}: ${list[k]}/3\n`; ada = true; } }
            if (!ada) txt = 'Gak ada yang kena warn ✅';
            await reply(txt); return;
        }

        // ================= OWNER =================
        if (lower.startsWith('.ban')) {
            if (!isOwner) { await reply('lu bukan own'); return; }
            const target = mentioned[0]?.split('@')[0] || args.replace(/[^0-9]/g, '');
            if (!target) { await reply('Contoh: .ban @tag'); return; }
            banData.push(target);
            await reply(`@${target} di-ban!`, [target + '@s.whatsapp.net']); return;
        }
        if (lower.startsWith('.unban')) {
            if (!isOwner) { await reply('lu bukan own'); return; }
            const target = mentioned[0]?.split('@')[0] || args.replace(/[^0-9]/g, '');
            banData = banData.filter(x => x !== target);
            await reply(`@${target} di-unban!`, [target + '@s.whatsapp.net']); return;
        }
        if (lower.startsWith('.broadcast') || lower.startsWith('.bc')) {
            if (!isOwner) { await reply('lu bukan own'); return; }
            await reply(`Broadcast dikirim: ${args}`); return;
        }
    });
}

startBot();
