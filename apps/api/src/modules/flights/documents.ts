import type { Booking } from '@prisma/client';
import PDFDocument from 'pdfkit';
import nodemailer from 'nodemailer';

type Leg = {
  segments?: {
    from: string;
    to: string;
    depart: string;
    arrive: string;
    operator: string;
    number: string;
  }[];
  from: string;
  to: string;
  date: string;
  number: string;
  airline: string;
  start: number;
  minutes: number;
  total: number;
  tax: number;
  via: string | null;
  refundable: boolean;
};
export const itinerary = (b: Booking) =>
  b.itinerary as unknown as { trip: { cabin: string }; flights: Leg[] };
const clock = (n: number) =>
  String(Math.floor(n / 60) % 24).padStart(2, '0') +
  ':' +
  String(n % 60).padStart(2, '0') +
  (n >= 1440 ? ' (+1 day)' : '');
function airSummary(b: Booking) {
  const segments = itinerary(b).flights.flatMap((f) => f.segments ?? []);
  return [
    b.inventory === 'live' ? 'Airline reservation' : 'TEST ONLY · Not valid for travel',
    'Reference ' + b.reference + ' · ' + b.status,
    'Airline PNR ' + (b.pnr ?? 'Unconfirmed'),
    'Ticket numbers ' + (b.tickets.join(', ') || 'None issued'),
    'Passenger names',
    ...(b.passengers as { name: string; family: string }[]).map((p) => p.name + ' ' + p.family),
    'Flight times at each airport',
    ...segments.map(
      (s) =>
        s.number +
        ' · ' +
        s.from +
        ' ' +
        s.depart.replace('T', ' ') +
        ' to ' +
        s.to +
        ' ' +
        s.arrive.replace('T', ' ') +
        ' · Operated by ' +
        s.operator,
    ),
    'Payment ' + b.paymentId + ' · INR ' + b.total,
    'Refund amount INR ' + b.refundAmount + ' · ' + (b.refundId ?? b.status),
  ].join('\n');
}
export function documentPdf(b: Booking, invoice = false): Promise<Buffer> {
  const airline = b.inventory === 'test' || b.inventory === 'live';
  const doc = new PDFDocument({ size: 'A4', margin: airline ? 44 : 0 });
  const chunks: Buffer[] = [];
  const output = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
  });
  if (airline) {
    doc
      .font('Helvetica-Bold')
      .fontSize(22)
      .fillColor('#102748')
      .text(invoice ? 'AeroVia · Payment receipt' : 'AeroVia · E-ticket itinerary');
    doc.moveDown().font('Helvetica').fontSize(12).text(airSummary(b), { lineGap: 6 });
    doc.end();
    return output;
  }
  const { trip, flights } = itinerary(b);
  const text = (s: string, x: number, y: number, size = 12, color = '#102748', bold = false) =>
    doc
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(size)
      .fillColor(color)
      .text(s, x, y, { width: 550 - x, height: size + 5, ellipsis: true, lineBreak: false });
  doc.rect(0, 0, 596, 134).fill('#102748');
  text('AeroVia', 40, 30, 25, 'white', true);
  text(invoice ? 'PAYMENT INVOICE' : 'E-TICKET', 40, 82, 17, '#9fcfff', true);
  text(b.reference, 370, 80, 18, 'white', true);
  text('SIMULATION ONLY   /   Not valid for travel or tax purposes', 40, 155, 13, '#115de7', true);
  text(trip.cabin + '    /    Times in IST    /    ' + b.status, 40, 192);
  flights.forEach((f, i) => {
    const y = 225 + i * 105;
    doc.roundedRect(40, y, 515, 92, 10).fill('#edf5ff');
    text(f.from + '   >   ' + f.to, 55, y + 15, 18, '#102748', true);
    text(f.date + '    ' + clock(f.start) + ' - ' + clock(f.start + f.minutes), 240, y + 18);
    text(
      f.airline +
        '  ' +
        f.number +
        '   /   ' +
        (f.via ? 'via ' + f.via : 'Non-stop') +
        '    /    INR ' +
        f.total,
      55,
      y + 55,
    );
  });
  text('PASSENGERS', 40, 453, 12, '#115de7', true);
  (b.passengers as { name: string }[]).forEach((p, i) =>
    text(i + 1 + '.  ' + p.name, 40, 478 + i * 17, 11),
  );
  const tax = flights.reduce((n, f) => n + f.tax, 0);
  text('Base INR ' + (b.total - tax) + '      Taxes INR ' + tax, 40, 650);
  text('Paid   INR ' + b.total, 40, 681, 19, '#115de7', true);
  text('Payment ' + b.paymentId + '    /    ' + b.paidAt?.toISOString().slice(0, 10), 40, 724, 11);
  text(
    'Refund amount INR ' +
      b.refundAmount +
      '   /   ' +
      (b.refundId ?? 'See My trips for current status'),
    40,
    754,
    11,
  );
  doc.end();
  return output;
}
export async function confirmation(b: Booking, to: string, send = false) {
  const transport =
    send && process.env.SMTP_URL
      ? nodemailer.createTransport(process.env.SMTP_URL)
      : nodemailer.createTransport({ streamTransport: true, buffer: true });
  const info = await transport.sendMail({
    from: process.env.MAIL_FROM || 'AeroVia <demo@example.com>',
    to,
    subject:
      (b.inventory === 'live' ? 'AeroVia · ' : 'AeroVia simulation · ') +
      b.reference +
      ' · ' +
      b.status,
    text:
      b.inventory !== 'mock'
        ? airSummary(b)
        : 'Test reservation ' +
          b.reference +
          ' is ' +
          b.status +
          '. Total INR ' +
          b.total +
          '. Refund amount INR ' +
          b.refundAmount +
          '. No real payment or travel entitlement.',
    attachments: await Promise.all(
      (b.status === 'PAID' && (b.inventory === 'mock' || b.tickets.length > 0)
        ? ['ticket', 'invoice']
        : ['invoice']
      ).map(async (name) => ({
        filename: b.reference + '-' + name + '.pdf',
        content: await documentPdf(b, name === 'invoice'),
      })),
    ),
  });
  return info.message as Buffer;
}
