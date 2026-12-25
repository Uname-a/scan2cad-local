// SPDX-License-Identifier: AGPL-3.0-only
// A fault report to send (CAPTURE.md Y97): what went wrong in the person's own
// words, and one text file made of it with what the app knows of the scanner
// (server capture/faultreport.js). Nothing is sent from here.

import { $ } from './core.js'
import { t } from '../i18n.js'
import { fail, notify } from '../ui.js'

$('#fr-open').onclick = () => $('#fr-dlg').showModal()
$('#fr-form').onsubmit = async (e) => {
  e.preventDefault()
  $('#fr-go').disabled = true
  try {
    const body = { what: $('#fr-what').value.trim(), scanner: $('#fr-scanner').value.trim(), serial: $('#fr-serial').checked, names: $('#fr-names').checked }
    const res = await fetch('/api/scanners/fault', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? res.statusText)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(await res.blob())
    a.download = `scan2cad-fault-${new Date().toISOString().slice(0, 10)}.txt`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    $('#fr-dlg').close()
    notify(t('The fault report is in your downloads. Read it, then send it as you choose.'))
  } catch (err) {
    fail(err)
  } finally {
    $('#fr-go').disabled = false
  }
}
