import nodemailer from 'nodemailer';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc, setDoc } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const ADMIN_EMAIL = 'kuryeantalyam@gmail.com';
const PRIMARY_OPERATOR_EMAIL = 'cantalyacanta@gmail.com';

function getFirestoreDb() {
  const fbApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return firebaseConfig.firestoreDatabaseId
    ? getFirestore(fbApp, firebaseConfig.firestoreDatabaseId)
    : getFirestore(fbApp);
}

function maskName(name?: string): string {
  if (!name || typeof name !== 'string' || !name.trim()) return 'M***';
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => `${p.charAt(0).toUpperCase()}***`)
    .join(' ');
}

function maskPhone(phone?: string): string {
  if (!phone || typeof phone !== 'string' || !phone.trim()) return '05** *** ** **';
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('90') && digits.length === 12) digits = '0' + digits.slice(2);
  else if (!digits.startsWith('0') && digits.length === 10) digits = '0' + digits;
  if (digits.length >= 7) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ** **`;
  return '05** *** ** **';
}

function maskAddress(addr?: string): string {
  if (!addr || typeof addr !== 'string' || !addr.trim()) {
    return 'Adres detayı gizlenmiştir (Kurye görevi kabul edince açılır)';
  }
  const clean = addr.trim();
  if (clean.length <= 12) return `${clean.slice(0, 4)}*** (Kabul edince açılır)`;
  const visibleLen = Math.min(18, Math.max(8, Math.floor(clean.length * 0.35)));
  return `${clean.slice(0, visibleLen)}... (Açık Adres & Kapı No Gizli - Talebi kabul edince açılır)`;
}

function isValidCourierEmail(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (
    clean.length > 5 &&
    clean.includes('@') &&
    clean.includes('.') &&
    !clean.endsWith('@antalyakurye.com') &&
    !clean.endsWith('@example.com') &&
    !clean.includes('example.com') &&
    !clean.includes('deneme')
  ) {
    return clean;
  }
  return null;
}

function jsonResponse(statusCode: number, body: Record<string, any>) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

export const handler = async (event: any) => {
  if (event.httpMethod === 'OPTIONS') {
    return jsonResponse(200, { ok: true });
  }

  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { success: false, error: 'Method Not Allowed' });
  }

  try {
    const payload = typeof event.body === 'string' ? JSON.parse(event.body || '{}') : (event.body || {});
    const order = payload.order;
    const requestedMode: string = payload.mode || 'auto';
    const force = Boolean(payload.force);
    const targetEmail = typeof payload.targetEmail === 'string' ? payload.targetEmail.trim().toLowerCase() : '';

    if (!order || typeof order !== 'object' || !order.id) {
      return jsonResponse(400, { success: false, error: 'Sipariş verisi eksik.' });
    }

    const smtpUser = (process.env.SMTP_USER || process.env.GMAIL_USER || ADMIN_EMAIL).trim();
    const smtpPass = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();

    if (!smtpPass) {
      return jsonResponse(200, {
        success: false,
        status: 'smtp_not_configured',
        error: 'Netlify ortam değişkenlerinde SMTP_PASS tanımlı değil.',
      });
    }

    const mode: 'admin_pending' | 'pool_broadcast' =
      requestedMode === 'admin_pending'
        ? 'admin_pending'
        : requestedMode === 'pool_broadcast'
        ? 'pool_broadcast'
        : order.status === 'pending_admin'
        ? 'admin_pending'
        : 'pool_broadcast';

    const db = getFirestoreDb();
    const orderDocRef = doc(db, 'delivery_requests', String(order.id));

    // Check Firestore deduplication before dispatching
    let existingDoc: any = null;
    try {
      const snap = await getDoc(orderDocRef);
      if (snap.exists()) existingDoc = snap.data();
    } catch {
      // Continue even if read fails
    }

    if (!force && existingDoc) {
      if (mode === 'admin_pending' && existingDoc.adminEmailDispatched === true) {
        return jsonResponse(200, {
          success: true,
          status: 'already_sent_admin',
          message: 'Yönetici bildirim maili zaten gönderilmiş.',
        });
      }
      if (mode === 'pool_broadcast' && existingDoc.emailDispatched === true) {
        return jsonResponse(200, {
          success: true,
          status: 'already_sent',
          message: 'Kurye havuzu bildirim maili zaten gönderilmiş.',
        });
      }
    }

    const isGmail = smtpUser.toLowerCase().endsWith('@gmail.com');
    const smtpHost = (process.env.SMTP_HOST || (isGmail ? 'smtp.gmail.com' : 'smtp.gmail.com')).trim();
    const smtpPort = Number(process.env.SMTP_PORT) || (isGmail ? 465 : 587);
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });

    const fromAddress = `"Antalya Şehir İçi Teslimat 7/24" <${smtpUser}>`;
    const trackingCode = String(order.trackingCode || order.id || 'ANT-0000');
    const senderDist = order.sender?.district || 'Antalya';
    const senderNeighborhood = order.sender?.neighborhood ? ` (${order.sender.neighborhood})` : '';
    const senderAddr = order.sender?.addressDetail || order.sender?.address || 'Adres belirtilmedi';
    const rawSenderPhone = order.sender?.contactPhone || order.sender?.phone || 'Telefon belirtilmedi';
    const rawSenderName = order.sender?.contactName || 'Müşteri';

    const receiverDist = order.receiver?.district || 'Antalya';
    const receiverNeighborhood = order.receiver?.neighborhood ? ` (${order.receiver.neighborhood})` : '';
    const receiverAddr = order.receiver?.addressDetail || order.receiver?.address || 'Adres belirtilmedi';
    const rawReceiverPhone = order.receiver?.contactPhone || order.receiver?.phone || 'Telefon belirtilmedi';
    const rawReceiverName = order.receiver?.contactName || 'Alıcı';

    const packageName = order.packageName || order.packageType || 'Standart Paket';
    const price = Number(order.price) || 200;
    const rawDistKm = Number(order.estimatedDistanceKm) || 0;
    const approxDist = rawDistKm > 0 ? `~${rawDistKm} km` : senderDist === receiverDist ? '~5-8 km' : '~12-18 km';

    let paymentLabel = 'Alıcı Ödemeli (Kapıda Nakit / Havale)';
    if (order.paymentMethod === 'sender_paid' || order.paymentMethod === 'gonderici_odemeli') {
      paymentLabel = 'Gönderici Ödemeli (Alırken Tahsil Edilecek)';
    } else if (order.paymentMethod === 'online_credit_card' || order.isPaid) {
      paymentLabel = 'Online Ödendi (Kredi Kartı)';
    } else if (order.paymentMethod === 'card_on_delivery') {
      paymentLabel = 'Kapıda Kredi Kartı';
    }

    const formattedDate = new Date().toLocaleString('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const nowIso = new Date().toISOString();
    const sentRecipients: string[] = [];

    if (mode === 'admin_pending') {
      const adminRecipients = Array.from(new Set([ADMIN_EMAIL, smtpUser.toLowerCase()].filter((e) => e.includes('@'))));
      const sourceTag = order.isVoiceOrder ? 'Sesli Asistan' : 'Misafir Müşteri';
      const subject = `[ONAY BEKLEYEN YENİ TALEP] #${trackingCode} | ${senderDist} -> ${receiverDist} | ${price} TL (${sourceTag})`;
      const text = [
        'ANTALYA TESLİMAT - ONAY BEKLEYEN YENİ SİPARİŞ',
        `Takip Kodu : #${trackingCode}`,
        `Kaynak     : ${sourceTag}`,
        `Zaman      : ${formattedDate}`,
        `Güzergah   : ${senderDist}${senderNeighborhood} -> ${receiverDist}${receiverNeighborhood} (${approxDist})`,
        `Ücret      : ${price} TL (${paymentLabel})`,
        `Paket      : ${packageName}`,
        '',
        `Gönderici  : ${rawSenderName} | ${rawSenderPhone}`,
        `Alış Adres : ${senderAddr}`,
        `Alıcı      : ${rawReceiverName} | ${rawReceiverPhone}`,
        `Teslimat   : ${receiverAddr}`,
        order.noteForCourier ? `Not        : ${order.noteForCourier}` : '',
        '',
        'Onaylamak için: https://antalyateslimat.com/yonetim',
      ]
        .filter(Boolean)
        .join('\n');

      const html = `<!DOCTYPE html><html lang="tr"><body style="margin:0;padding:16px;background:#03140e;font-family:Arial,sans-serif;color:#fff;">
        <div style="max-width:600px;margin:0 auto;background:#022017;border:1px solid #f59e0b;border-radius:16px;overflow:hidden;">
          <div style="background:linear-gradient(135deg,#b45309,#92400e);padding:18px 22px;">
            <div style="font-size:11px;font-weight:800;color:#fde68a;text-transform:uppercase;">⏳ ONAY BEKLEYEN YENİ TALEP (${sourceTag})</div>
            <h1 style="margin:8px 0 4px;font-size:22px;color:#fff;">Takip No: #${trackingCode}</h1>
            <p style="margin:0;font-size:13px;color:#fef3c7;">${senderDist} ➔ ${receiverDist} | ${approxDist} | <strong>${price} TL</strong></p>
          </div>
          <div style="padding:20px 22px;font-size:13px;line-height:1.5;color:#d1fae5;">
            <p><strong>Gönderici:</strong> ${rawSenderName} (${rawSenderPhone})<br>${senderDist}${senderNeighborhood} — ${senderAddr}</p>
            <p><strong>Alıcı:</strong> ${rawReceiverName} (${rawReceiverPhone})<br>${receiverDist}${receiverNeighborhood} — ${receiverAddr}</p>
            <p><strong>Paket:</strong> ${packageName} | <strong>Ödeme:</strong> ${paymentLabel}</p>
            ${order.noteForCourier ? `<p><strong>Not:</strong> ${order.noteForCourier}</p>` : ''}
            <div style="text-align:center;margin-top:20px;">
              <a href="https://antalyateslimat.com/yonetim" style="display:inline-block;background:#f59e0b;color:#0f172a;font-weight:800;font-size:14px;padding:12px 24px;border-radius:10px;text-decoration:none;">Talebi İncele & Kurye Havuzuna Onayla</a>
            </div>
          </div>
        </div>
      </body></html>`;

      await transporter.sendMail({
        from: fromAddress,
        to: adminRecipients.join(', '),
        replyTo: ADMIN_EMAIL,
        subject,
        text,
        html,
        priority: 'high',
        headers: { 'X-Priority': '1', 'X-MSMail-Priority': 'High', Importance: 'high' },
      });

      sentRecipients.push(...adminRecipients);

      await setDoc(
        orderDocRef,
        { adminEmailDispatched: true, adminEmailDispatchedAt: nowIso },
        { merge: true }
      ).catch(() => {});

      return jsonResponse(200, {
        success: true,
        status: 'sent_admin_pending',
        recipientsCount: sentRecipients.length,
        message: 'Onay bekleyen talep yönetici e-posta adresine iletildi.',
      });
    }

    // POOL BROADCAST MODE: Admin + ALL registered couriers from Cloud Firestore
    const recipientSet = new Set<string>([ADMIN_EMAIL, smtpUser.toLowerCase()]);
    if (targetEmail && targetEmail.includes('@')) {
      recipientSet.clear();
      recipientSet.add(targetEmail);
    } else {
      try {
        const usersSnap = await getDocs(collection(db, 'users'));
        usersSnap.forEach((docSnap) => {
          const u: any = docSnap.data();
          if (u && (u.role === 'courier' || u.isCourier === true)) {
            const valid = isValidCourierEmail(u.email);
            if (valid) recipientSet.add(valid);
          }
        });
      } catch (err: any) {
        console.warn('[NETLIFY MAIL] Could not fetch Firestore courier list:', err?.message);
      }
      recipientSet.add(PRIMARY_OPERATOR_EMAIL);
    }

    const allRecipients = Array.from(recipientSet);
    const primaryRecipients = allRecipients.filter(
      (e) => e === ADMIN_EMAIL || e === PRIMARY_OPERATOR_EMAIL || e === smtpUser.toLowerCase()
    );
    if (primaryRecipients.length === 0) primaryRecipients.push(allRecipients[0] || ADMIN_EMAIL);

    const otherCouriers = allRecipients.filter((e) => !primaryRecipients.includes(e));

    const maskedSenderName = maskName(rawSenderName);
    const maskedSenderPhone = maskPhone(rawSenderPhone);
    const maskedSenderAddr = maskAddress(senderAddr);
    const maskedReceiverName = maskName(rawReceiverName);
    const maskedReceiverPhone = maskPhone(rawReceiverPhone);
    const maskedReceiverAddr = maskAddress(receiverAddr);

    const subject = `[YENİ MÜŞTERİ TALEBİ] #${trackingCode} | ${senderDist} ➔ ${receiverDist} (${approxDist}) | ${price} TL (${paymentLabel})`;
    const text = [
      'ANTALYA ŞEHİR İÇİ MOTO KURYE - YENİ TALEP',
      `Takip Kodu     : #${trackingCode}`,
      `Talep Zamanı   : ${formattedDate}`,
      `Güzergah       : ${senderDist}${senderNeighborhood} -> ${receiverDist}${receiverNeighborhood}`,
      `Yaklaşık Mesafe: ${approxDist}`,
      `Ücret          : ${price} TL`,
      `Ödeme Türü     : ${paymentLabel}`,
      `Paket          : ${packageName}`,
      '',
      `Gönderici      : ${maskedSenderName} | ${maskedSenderPhone}`,
      `Alış Adresi    : ${maskedSenderAddr}`,
      `Alıcı          : ${maskedReceiverName} | ${maskedReceiverPhone}`,
      `Teslimat Adresi: ${maskedReceiverAddr}`,
      order.noteForCourier ? `Kurye Notu     : ${order.noteForCourier}` : '',
      '',
      'Kurye Havuzu   : https://antalyateslimat.com/#pakettalebi',
    ]
      .filter(Boolean)
      .join('\n');

    const html = `<!DOCTYPE html><html lang="tr"><body style="margin:0;padding:16px;background:#03140e;font-family:Arial,sans-serif;color:#fff;">
      <div style="max-width:600px;margin:0 auto;background:#022017;border:1px solid #059669;border-radius:16px;overflow:hidden;">
        <div style="background:linear-gradient(135deg,#047857,#065f46);padding:20px 24px;">
          <div style="font-size:11px;font-weight:800;color:#a7f3d0;text-transform:uppercase;">⚡ YENİ MÜŞTERİ TALEBİ</div>
          <h1 style="margin:10px 0 4px;font-size:24px;color:#fff;">Takip No: #${trackingCode}</h1>
          <p style="margin:0;font-size:14px;color:#ecfdf5;font-weight:600;">${senderDist} ➔ ${receiverDist} | ${approxDist} | <span style="color:#fde047;">${price} TL</span></p>
        </div>
        <div style="padding:22px 24px;font-size:13px;line-height:1.5;color:#d1fae5;">
          <p><strong>📍 Alınacak Yer:</strong> ${maskedSenderName} (${maskedSenderPhone})<br>${senderDist}${senderNeighborhood} — ${maskedSenderAddr}</p>
          <p><strong>🎯 Teslimat Yeri:</strong> ${maskedReceiverName} (${maskedReceiverPhone})<br>${receiverDist}${receiverNeighborhood} — ${maskedReceiverAddr}</p>
          <p><strong>📦 Paket:</strong> ${packageName} | <strong>💳 Ödeme:</strong> ${paymentLabel}</p>
          ${order.noteForCourier ? `<p><strong>💬 Müşteri Notu:</strong> ${order.noteForCourier}</p>` : ''}
          <div style="text-align:center;margin-top:22px;">
            <a href="https://antalyateslimat.com/#pakettalebi" style="display:inline-block;background:#059669;color:#fff;font-weight:800;font-size:15px;padding:13px 26px;border-radius:12px;text-decoration:none;">🛵 Kurye Havuzunda Gör & Talebi Kabul Et</a>
          </div>
        </div>
      </div>
    </body></html>`;

    // 1. Primary direct delivery to Admin & Operator
    try {
      await transporter.sendMail({
        from: fromAddress,
        to: primaryRecipients.join(', '),
        replyTo: ADMIN_EMAIL,
        subject,
        text,
        html,
        priority: 'high',
        headers: { 'X-Priority': '1', 'X-MSMail-Priority': 'High', Importance: 'high' },
      });
      sentRecipients.push(...primaryRecipients);
    } catch (err: any) {
      console.error('[NETLIFY MAIL PRIMARY ERR]', err?.message);
    }

    // 2. Broadcast BCC to all registered couriers in chunks of 25
    const chunkSize = 25;
    for (let i = 0; i < otherCouriers.length; i += chunkSize) {
      const chunk = otherCouriers.slice(i, i + chunkSize);
      try {
        await transporter.sendMail({
          from: fromAddress,
          to: `"Antalya Nöbetçi Kurye Bildirim Ağı" <${smtpUser}>`,
          bcc: chunk,
          replyTo: ADMIN_EMAIL,
          subject,
          text,
          html,
          priority: 'high',
          headers: { 'X-Priority': '1', 'X-MSMail-Priority': 'High', Importance: 'high' },
        });
        sentRecipients.push(...chunk);
      } catch (err: any) {
        console.error('[NETLIFY MAIL BCC ERR]', err?.message);
      }
    }

    if (sentRecipients.length > 0) {
      await setDoc(
        orderDocRef,
        { emailDispatched: true, emailDispatchedAt: nowIso, forceDispatchEmail: false },
        { merge: true }
      ).catch(() => {});

      return jsonResponse(200, {
        success: true,
        status: 'sent',
        recipientsCount: sentRecipients.length,
        message: `#${trackingCode} için ${sentRecipients.length} alıcıya (yönetici + kuryeler) e-posta iletildi.`,
      });
    }

    return jsonResponse(500, {
      success: false,
      status: 'failed',
      error: 'SMTP sunucusuna e-posta gönderilemedi.',
    });
  } catch (err: any) {
    console.error('[NETLIFY SEND ORDER EMAIL ERR]', err?.message);
    return jsonResponse(500, {
      success: false,
      error: err?.message || 'E-posta gönderim hatası',
    });
  }
};
