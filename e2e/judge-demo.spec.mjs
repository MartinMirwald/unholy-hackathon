import { test, expect } from '@playwright/test'
import { fakeRealtime } from './fake-realtime.mjs'

const record = process.env.RECORD_DEMO === '1'
test.use({ serviceWorkers: 'block', viewport: { width: 834, height: 1112 }, video: record ? { mode: 'on', size: { width: 834, height: 1112 } } : 'off' })

test('judge flow: answered queue, unreadable meter, retake, evidence and shared handover', async ({ page }) => {
  test.setTimeout(record ? 155000 : 45000)
  const started = Date.now()
  const pause = async seconds => { if (record) await page.waitForTimeout(seconds * 1000) }
  await page.addInitScript(fakeRealtime)
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    if (window !== window.top) return
    const label = document.createElement('div')
    label.textContent = 'FICTIONAL DEMO · mocked voice + vision · tablet browser'
    label.style.cssText = 'position:fixed;bottom:0;left:0;right:0;background:#17233b;color:white;text-align:center;padding:4px;z-index:9999;font:12px system-ui'
    document.body.append(label)
  }))
  await page.route(url => !['localhost','127.0.0.1'].includes(url.hostname), r => r.abort())
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch(), boot = await response.json()
    await route.fulfill({json:{...boot,transcription:null,connected:false,realtime:{available:true,model:'mocked-demo',seconds:180}}})
  })
  await page.route('**/api/realtime/session',r => r.fulfill({json:{sdp:'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n',seconds:180,id:'00000000-0000-4000-8000-000000000001'}}))
  await page.route('**/api/realtime/session/*/end',r => r.fulfill({json:{closed:true}}))
  let checks = 0
  await page.route('**/api/survey/inspect', route => {
    checks++
    const {kind} = route.request().postDataJSON()
    return route.fulfill({json:kind === 'meter' && checks === 2
      ? {status:'retake',reason:'Glare hides the reading. Retake from slightly to the left so the display is readable.',serial:null,reading:null}
      : {status:'accepted',reason:'Fictional demo check: required details visible; confirm against the photo.',serial:kind==='meter'?'DEMO-001':null,reading:kind==='meter'?'48312.7':null}})
  })
  await page.goto('/survey')
  await page.getByRole('button',{name:'Use room template',exact:true}).click()
  await page.getByRole('button',{name:'Close plan editor',exact:true}).click()
  await page.getByRole('button',{name:'Confirm layout',exact:true}).click()
  await pause(9)
  await page.locator('[data-view="conversation"]').click()
  const visit = page.frameLocator('#conversation-host iframe')
  await visit.getByRole('button',{name:'Start recording',exact:true}).click()
  await pause(7)
  await visit.getByRole('button',{name:'Everyone agrees. Start recording'}).click()
  await visit.getByRole('button',{name:'Join with WebRTC'}).click()
  await visit.getByRole('button',{name:'Connect live voice'}).click()
  const frame = page.frames().find(frame => frame.url().includes('embedded=1'))
  const emit = event => frame.evaluate(event => window.__realtime.emit(event),event)
  await frame.waitForFunction(()=>window.__realtime.channel?.readyState==='open')
  await emit({type:'session.created'})
  await emit({type:'input_audio_buffer.speech_started',item_id:'setup'})
  await emit({type:'conversation.item.input_audio_transcription.completed',item_id:'setup',transcript:'We would like solar panels and a wallbox.'})
  await emit({type:'input_audio_buffer.speech_stopped',item_id:'setup'})
  await pause(7)
  await emit({type:'input_audio_buffer.speech_started',item_id:'answer'})
  await visit.getByRole('button',{name:'Ask at next pause',exact:true}).click()
  await pause(7)
  await emit({type:'input_audio_buffer.speech_stopped',item_id:'answer'})
  await emit({type:'conversation.item.input_audio_transcription.completed',item_id:'answer',transcript:'Installation should be in two to three months.'})
  await expect(visit.getByRole('region',{name:'Live copilot'}).getByRole('status')).toHaveText('Listening for the next turn.')
  expect(await frame.evaluate(()=>window.__realtime.sent.filter(e=>e.type==='response.create').length)).toBe(0)
  await pause(8)
  await page.locator('[data-view="walk"]').click()
  await expect(page.locator('#capture-status')).toBeVisible()
  for (const row of await page.locator('.room-directory [data-action="room"]').all()) {
    await row.click(); await page.getByRole('button',{name:'✓ Room walked',exact:true}).click()
  }
  await page.getByRole('button',{name:'+ Add electricity meter',exact:true}).click()
  await page.getByLabel('Meter label').fill('DEMO · Kitchen meter')
  await page.getByRole('button',{name:'Save meter',exact:true}).click()
  await page.getByRole('button',{name:'Confirm this position',exact:true}).click()
  await pause(8)
  const photo = async (index, kind) => {
    const response = await page.request.get('/photo/' + index)
    await page.locator('#evidence-file').setInputFiles({name:'fictional-demo-' + kind + '.jpeg',mimeType:'image/jpeg',buffer:await response.body()})
    await expect(page.locator('#atlas-toast')).toContainText('Photo saved')
  }
  for (const [kind,index] of [['cabinet',19],['meter',35]]) {
    await page.locator(`.capture-slot [data-kind="${kind}"]`).click(); await photo(index,kind)
  }
  await page.getByRole('button',{name:'Departure check ↗'}).click()
  await page.getByRole('button',{name:'Check 2 new photos',exact:true}).click()
  await expect(page.locator('.review-photo').last().getByText('Retake needed',{exact:true})).toBeVisible()
  await pause(13)
  await page.locator('.review-photo').first().getByRole('checkbox').check()
  await page.getByRole('button',{name:'Confirm photo',exact:true}).click()
  await page.locator('.review-photo').last().getByRole('button',{name:'Retake photo',exact:true}).click()
  await photo(11,'meter-retake')
  await page.getByRole('button',{name:'Check 1 new photo',exact:true}).click()
  await page.getByLabel('Literal serial number').fill('DEMO-001')
  await pause(11)
  await page.getByRole('checkbox').check()
  await page.getByRole('button',{name:'Confirm values & photo',exact:true}).click()
  await page.getByRole('button',{name:'Complete visit',exact:true}).click()
  await pause(8)
  await page.locator('#capture-status [data-action="leave-voice"]').click()
  await expect(page.locator('#capture-status [data-action="leave-voice"]')).toHaveCount(0)
  await page.locator('#capture-status [data-action="stop-capture"]').click()
  await expect(page.locator('#capture-status')).toBeHidden()
  await page.locator('[data-view="handover"]').click()
  await expect(visit.getByRole('heading',{name:'Room and meter evidence'})).toBeVisible()
  await expect(visit.getByText('serial DEMO-001',{exact:false})).toBeVisible()
  await expect(visit.getByText('Spatial evidence confirmed',{exact:false})).toBeVisible()
  // Leave the recorded final frame on the planner's evidence handover.
  if (record) await page.waitForTimeout(Math.max(0,120000-(Date.now()-started)))
})
