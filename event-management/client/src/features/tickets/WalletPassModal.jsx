import { useState } from 'react'
import { escapeHtml } from '../../lib/format'
import { Badge, Button, Modal } from '../../shared/ui'

export function WalletPassModal({ ticket, onClose, onDownloadPdf, downloadingCode = '' }) {
  const [highBrightness, setHighBrightness] = useState(true)

  if (!ticket) return null

  const eventDate = ticket.event?.startDate
    ? new Date(ticket.event.startDate).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
      })
    : 'Schedule TBD'

  function handleSaveOfflinePass() {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tickety Wallet Pass · ${escapeHtml(ticket.ticketCode)}</title><style>body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#121026;color:#FBF7F0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px}.pass{max-width:360px;width:100%;background:#1E1B4B;border:2px solid #FFB400;border-radius:24px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.5)}.head{background:#F2542D;padding:18px 20px;color:#fff}.head small{letter-spacing:0.18em;font-size:10px;font-weight:800;display:block;text-transform:uppercase}.head h1{margin:6px 0 0;font-size:20px;line-height:1.2}.body{padding:20px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:12px;font-size:12px;margin-bottom:18px}.meta span{display:block;font-size:10px;color:#FFB400;text-transform:uppercase;letter-spacing:0.1em}.meta strong{display:block;margin-top:2px}.qr{background:#FFFFFF;border-radius:16px;padding:16px;text-align:center;color:#14121A}.qr img{width:200px;height:200px;display:block;margin:0 auto}.qr code{display:block;margin-top:10px;font-size:13px;font-weight:700}.sig{margin-top:12px;text-align:center;font-size:11px;color:#CBC6F2;font-family:monospace}</style></head><body><main class="pass"><div class="head"><small>Tickety Mobile Pass</small><h1>${escapeHtml(ticket.event?.title || 'Event Pass')}</h1></div><div class="body"><div class="meta"><div><span>Date & Time</span><strong>${escapeHtml(eventDate)} IST</strong></div><div><span>Tier</span><strong>${escapeHtml(ticket.packageName || 'Standard')}</strong></div><div><span>Guest</span><strong>${escapeHtml(ticket.holderName)}</strong></div><div><span>Venue</span><strong>${escapeHtml(ticket.event?.venue || ticket.event?.city || 'Venue TBD')}</strong></div></div><div class="qr">${ticket.qrDataUrl ? `<img src="${ticket.qrDataUrl}" alt="Ticket QR">` : ''}<code>${escapeHtml(ticket.ticketCode)}</code></div><p class="sig">SIG ${escapeHtml(ticket.qrSignature || '')} · REF ${escapeHtml(ticket.booking?.bookingRef || '')}</p></div></main></body></html>`
    const blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const link = document.createElement('a')
    link.href = blobUrl
    link.download = `${ticket.ticketCode}-wallet-pass.html`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(blobUrl)
  }

  return (
    <Modal open={Boolean(ticket)} onClose={onClose} title="Mobile Wallet Pass">
      <div className="space-y-4">
        <div
          className={`overflow-hidden rounded-[22px] border-2 border-[#FFB400] transition ${
            highBrightness ? 'bg-[#1E1B4B] text-[#FBF7F0]' : 'bg-[var(--surface-card)] text-[var(--text-primary)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 bg-[#F2542D] px-5 py-3.5 text-[#FFFFFF]">
            <div>
              <span className="block text-[10px] font-extrabold tracking-[0.18em] uppercase">
                Tickety · Admit One
              </span>
              <h3 className="font-display-wide mt-0.5 text-lg font-extrabold leading-snug">
                {ticket.event?.title || 'Event Pass'}
              </h3>
            </div>
            <Badge tone="neutral">{ticket.packageName || 'Standard'}</Badge>
          </div>

          <div className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="block text-[10px] font-bold tracking-wider text-[#FFB400] uppercase">
                  When (IST)
                </span>
                <strong className="mt-0.5 block">{eventDate}</strong>
              </div>
              <div>
                <span className="block text-[10px] font-bold tracking-wider text-[#FFB400] uppercase">
                  Where
                </span>
                <strong className="mt-0.5 block">
                  {ticket.event?.venue || ticket.event?.city || 'Venue TBD'}
                </strong>
              </div>
              <div>
                <span className="block text-[10px] font-bold tracking-wider text-[#FFB400] uppercase">
                  Pass Holder
                </span>
                <strong className="mt-0.5 block">{ticket.holderName}</strong>
              </div>
              <div>
                <span className="block text-[10px] font-bold tracking-wider text-[#FFB400] uppercase">
                  Booking Ref
                </span>
                <strong className="mt-0.5 block font-mono">
                  {ticket.booking?.bookingRef || '—'}
                </strong>
              </div>
            </div>

            <div className="border-t border-dashed border-white/25 pt-4">
              <div className="mx-auto max-w-[240px] rounded-2xl bg-[#FFFFFF] p-4 text-center text-[#14121A] shadow-md">
                {ticket.qrDataUrl && (
                  <img
                    src={ticket.qrDataUrl}
                    alt={`Wallet QR for ${ticket.ticketCode}`}
                    className="mx-auto h-44 w-44"
                  />
                )}
                <p className="mt-2 font-mono text-xs font-extrabold">{ticket.ticketCode}</p>
                <p className="mt-0.5 font-mono text-[10px] text-[#524F7A]">
                  SIG: {ticket.qrSignature}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setHighBrightness((v) => !v)}
            className="cursor-pointer rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
          >
            {highBrightness ? 'Standard theme' : 'High-contrast gate scan'}
          </button>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleSaveOfflinePass}>
              Save Offline Pass
            </Button>
            {onDownloadPdf && (
              <Button
                type="button"
                size="sm"
                disabled={downloadingCode === ticket.ticketCode}
                onClick={() => onDownloadPdf(ticket.ticketCode)}
              >
                {downloadingCode === ticket.ticketCode ? 'Generating PDF...' : 'Download PDF'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
