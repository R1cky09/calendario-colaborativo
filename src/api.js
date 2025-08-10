export async function listEvents() {
  const r = await fetch('/api/events');
  if (!r.ok) throw new Error('GET /api/events failed');
  return r.json();
}
export async function upsertEvent(ev) {
  const r = await fetch('/api/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ev),
  });
  if (!r.ok) throw new Error('POST /api/events failed');
}
export async function deleteEventById(id) {
  const r = await fetch(`/api/events/${id}`, { method: 'DELETE' });
  if (!r.ok) throw new Error('DELETE /api/events/:id failed');
}
export async function clearEvents() {
  const r = await fetch(`/api/events`, { method: 'DELETE' });
  if (!r.ok) throw new Error('DELETE /api/events failed');
}
