import React, { useEffect, useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import listPlugin from "@fullcalendar/list";
import esLocale from "@fullcalendar/core/locales/es";
import { listEvents, upsertEvent, deleteEventById, clearEvents } from "./api";

// Utilidades simples
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const toLocalDateTimeValue = (d) => {
  if (!d) return "";
  const pad = (n) => String(n).padStart(2, "0");
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hour = pad(d.getHours());
  const min = pad(d.getMinutes());
  return `${year}-${month}-${day}T${hour}:${min}`;
};
const parseLocalDateTime = (str) => {
  // str: "YYYY-MM-DDTHH:MM"
  if (!str) return null;
  const [date, time] = str.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = (time || "00:00").split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm);
};

export default function TeamCalendar() {
  // Personas: id, name, color, visible
  const [people, setPeople] = useState(() => {
    const saved = localStorage.getItem("tc_people");
    if (saved) return JSON.parse(saved);
    return [
      { id: "rojo", name: "Persona rojo", color: "#ef4444", visible: true },
      { id: "azul", name: "Persona azul", color: "#3b82f6", visible: true },
    ];
  });

  const [currentPersonId, setCurrentPersonId] = useState(
    () => localStorage.getItem("tc_currentPersonId") || people[0]?.id || "rojo"
  );

  // Eventos: FullCalendar event objects con extendedProps.personId
  const [events, setEvents] = useState(() => {
    const saved = localStorage.getItem("tc_events");
    if (saved) return JSON.parse(saved);
    return [];
  });

  useEffect(() => localStorage.setItem("tc_people", JSON.stringify(people)), [people]);
  useEffect(() => localStorage.setItem("tc_events", JSON.stringify(events)), [events]);
  useEffect(() => localStorage.setItem("tc_currentPersonId", currentPersonId), [currentPersonId]);

  // ⬇️ NUEVO: carga inicial desde backend (si falla, seguimos con localStorage)
  useEffect(() => {
    (async () => {
      try {
        const serverEvents = await listEvents();
        if (Array.isArray(serverEvents)) setEvents(serverEvents);
      } catch (e) {
        console.warn("No pude cargar del backend, continúo con localStorage:", e);
      }
    })();
  }, []);

  const calendarRef = useRef(null);

  // Formulario de creación/edición rápida
  const [form, setForm] = useState({
    id: null,
    title: "",
    allDay: false,
    start: "",
    end: "",
    personId: currentPersonId,
  });

  useEffect(() => {
    setForm((f) => ({ ...f, personId: currentPersonId }));
  }, [currentPersonId]);

  const visiblePeople = useMemo(
    () => new Set(people.filter((p) => p.visible).map((p) => p.id)),
    [people]
  );

  const displayedEvents = useMemo(() => {
    return events
      .filter((ev) => visiblePeople.has(ev.extendedProps.personId))
      .map((ev) => {
        const person = people.find((p) => p.id === ev.extendedProps.personId);
        const color = person?.color || "#9ca3af"; // gris por defecto
        return {
          ...ev,
          backgroundColor: color,
          borderColor: color,
        };
      });
  }, [events, people, visiblePeople]);

  const resetForm = () =>
    setForm({ id: null, title: "", allDay: false, start: "", end: "", personId: currentPersonId });

  // ⬇️ MIN CAMBIO: guardar también en backend
  const addOrUpdateEvent = async (e) => {
    e?.preventDefault?.();
    const person = people.find((p) => p.id === form.personId);
    if (!person) return alert("Selecciona una persona válida.");
    if (!form.title.trim()) return alert("El evento necesita un título.");

    const start = form.allDay ? new Date(form.start + "T00:00") : parseLocalDateTime(form.start);
    const end = form.allDay
      ? (form.end ? new Date(form.end + "T00:00") : new Date(form.start + "T00:00"))
      : parseLocalDateTime(form.end);

    if (!start) return alert("Debes indicar fecha/hora de inicio.");

    const data = {
      id: form.id || uid(),
      title: form.title.trim(),
      start: start.toISOString(),
      end: end ? end.toISOString() : undefined,
      allDay: !!form.allDay,
      extendedProps: { personId: person.id },
    };

    setEvents((prev) => {
      const exists = prev.some((x) => x.id === data.id);
      return exists ? prev.map((x) => (x.id === data.id ? data : x)) : [...prev, data];
    });

    try { await upsertEvent(data); } catch (err) { console.warn("No pude guardar en backend:", err); }

    resetForm();
  };

  // ⬇️ MIN CAMBIO: actualizar también en backend
  const handleEventChange = async (changeInfo) => {
    const { event } = changeInfo;
    setEvents((prev) =>
      prev.map((ev) =>
        ev.id === event.id
          ? {
              ...ev,
              start: event.start?.toISOString(),
              end: event.end?.toISOString(),
              allDay: event.allDay,
            }
          : ev
      )
    );

    const pid =
      event.extendedProps?.personId ||
      events.find((e) => e.id === event.id)?.extendedProps?.personId;

    try {
      await upsertEvent({
        id: event.id,
        title: event.title,
        start: event.start?.toISOString(),
        end: event.end?.toISOString(),
        allDay: event.allDay,
        extendedProps: { personId: pid },
      });
    } catch (err) {
      console.warn("No pude actualizar en backend:", err);
    }
  };

  // ⬇️ MIN CAMBIO: borrar/renombrar también en backend
  const handleEventClick = async (clickInfo) => {
    const ev = clickInfo.event;
    const personId = events.find((e) => e.id === ev.id)?.extendedProps?.personId;
    const person = people.find((p) => p.id === personId);
    const nuevoTitulo = window.prompt(
      `Editar título del evento (dejar vacío para eliminar)\nPersona: ${person?.name || personId}`,
      ev.title
    );
    if (nuevoTitulo === null) return; // cancelado
    if (nuevoTitulo.trim() === "") {
      setEvents((prev) => prev.filter((x) => x.id !== ev.id));
      try { await deleteEventById(ev.id); } catch (err) { console.warn("No pude borrar en backend:", err); }
      return;
    }
    setEvents((prev) => prev.map((x) => (x.id === ev.id ? { ...x, title: nuevoTitulo.trim() } : x)));
    try {
      await upsertEvent({
        id: ev.id,
        title: nuevoTitulo.trim(),
        start: ev.start?.toISOString(),
        end: ev.end?.toISOString(),
        allDay: ev.allDay,
        extendedProps: { personId }
      });
    } catch (err) {
      console.warn("No pude actualizar título en backend:", err);
    }
  };

  const handleSelect = (selectInfo) => {
    // Prefill el formulario con el rango seleccionado
    const start = selectInfo.start;
    const end = selectInfo.end;
    const allDay = selectInfo.allDay;

    setForm({
      id: null,
      title: "",
      allDay,
      start: allDay ? start.toISOString().slice(0, 10) : toLocalDateTimeValue(start),
      end: allDay ? end.toISOString().slice(0, 10) : toLocalDateTimeValue(end),
      personId: currentPersonId,
    });
  };

  const addPerson = (e) => {
    e.preventDefault();
    const name = e.target.personName.value.trim();
    const color = e.target.personColor.value;
    if (!name) return alert("Ponle un nombre a la persona");
    const id = name.toLowerCase().replace(/\s+/g, "-");
    if (people.some((p) => p.id === id)) return alert("Ya existe una persona con ese nombre.");
    setPeople((prev) => [...prev, { id, name, color, visible: true }]);
    e.target.reset();
  };

  const togglePerson = (id) => {
    setPeople((prev) => prev.map((p) => (p.id === id ? { ...p, visible: !p.visible } : p)));
  };

  // ⬇️ MIN CAMBIO: limpiar también en backend
  const removeAll = async () => {
    if (confirm("¿Eliminar TODOS los eventos?")) {
      setEvents([]);
      try { await clearEvents(); } catch (err) { console.warn("No pude limpiar backend:", err); }
    }
  };

  const eventContent = (arg) => {
    const personId = arg.event.extendedProps.personId;
    const person = people.find((p) => p.id === personId);
    return (
      <div className="flex items-center gap-1">
        <span className="inline-block w-2 h-2 rounded-full" style={{ background: person?.color || "#9ca3af" }} />
        <span className="truncate">{arg.event.title}</span>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <div className="max-w-7xl mx-auto p-4 md:px-6">
        <header className="mb-4 md:mb-6">
          <h1 className="text-2xl md:text-3xl font-bold">Calendario colaborativo por personas</h1>
          <p className="text-sm text-gray-600 mt-1">
            Cada persona agrega sus eventos con su color. Todos ven todo y pueden organizarse.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 md:gap-6">
          {/* Panel lateral */}
          <aside className="lg:col-span-1 space-y-6">
            <section className="bg-white rounded-2xl shadow p-4">
              <h2 className="font-semibold mb-3">Personas</h2>
              <div className="space-y-2">
                {people.map((p) => (
                  <label key={p.id} className="flex items-center justify-between rounded-lg border p-2">
                    <div className="flex items-center gap-2">
                      <input type="checkbox" checked={p.visible} onChange={() => togglePerson(p.id)} />
                      <span className="inline-block w-3 h-3 rounded-full" style={{ background: p.color }} />
                      <span>{p.name}</span>
                    </div>
                    <input
                      type="radio"
                      name="currentPerson"
                      checked={currentPersonId === p.id}
                      onChange={() => setCurrentPersonId(p.id)}
                      title="Persona actual para crear eventos"
                    />
                  </label>
                ))}
              </div>
              <form onSubmit={addPerson} className="mt-4 border-t pt-4 space-y-2">
                <h3 className="font-medium">Añadir persona</h3>
                <input
                  name="personName"
                  placeholder="Nombre (ej. Persona verde)"
                  className="w-full border rounded-md px-3 py-2"
                />
                <div className="flex items-center gap-2">
                  <label className="text-sm text-gray-600">Color:</label>
                  <input name="personColor" type="color" defaultValue="#22c55e" />
                </div>
                <button className="w-full rounded-lg bg-gray-900 text-white py-2 hover:opacity-90">Guardar</button>
              </form>
            </section>

            <section className="bg-white rounded-2xl shadow p-4">
              <h2 className="font-semibold mb-3">Nuevo evento</h2>
              <form onSubmit={addOrUpdateEvent} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-sm text-gray-600">Título</label>
                  <input
                    className="w-full border rounded-md px-3 py-2"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Reunión, entrega, etc."
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id="allDay"
                    type="checkbox"
                    checked={form.allDay}
                    onChange={(e) => setForm({ ...form, allDay: e.target.checked })}
                  />
                  <label htmlFor="allDay" className="text-sm">Evento de día completo</label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-sm text-gray-600">Inicio</label>
                    {form.allDay ? (
                      <input
                        type="date"
                        className="w-full border rounded-md px-3 py-2"
                        value={form.start}
                        onChange={(e) => setForm({ ...form, start: e.target.value })}
                      />
                    ) : (
                      <input
                        type="datetime-local"
                        className="w-full border rounded-md px-3 py-2"
                        value={form.start}
                        onChange={(e) => setForm({ ...form, start: e.target.value })}
                      />
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-sm text-gray-600">Fin</label>
                    {form.allDay ? (
                      <input
                        type="date"
                        className="w-full border rounded-md px-3 py-2"
                        value={form.end}
                        onChange={(e) => setForm({ ...form, end: e.target.value })}
                      />
                    ) : (
                      <input
                        type="datetime-local"
                        className="w-full border rounded-md px-3 py-2"
                        value={form.end}
                        onChange={(e) => setForm({ ...form, end: e.target.value })}
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-sm text-gray-600">Persona</label>
                  <select
                    className="w-full border rounded-md px-3 py-2"
                    value={form.personId}
                    onChange={(e) => setForm({ ...form, personId: e.target.value })}
                  >
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button className="flex-1 rounded-lg bg-blue-600 text-white py-2 hover:opacity-90">
                    {form.id ? "Actualizar" : "Añadir"}
                  </button>
                  <button type="button" onClick={resetForm} className="rounded-lg border px-3 py-2">
                    Limpiar
                  </button>
                </div>
              </form>
            </section>

            <section className="bg-white rounded-2xl shadow p-4">
              <h2 className="font-semibold mb-2">Acciones</h2>
              <button onClick={removeAll} className="w-full rounded-lg bg-red-600 text-white py-2 hover:opacity-90">
                Borrar todos los eventos
              </button>
              <p className="text-xs text-gray-500 mt-3">
                Sugerencia: también puedes crear eventos seleccionando con el mouse en el calendario.
              </p>
            </section>
          </aside>

          {/* Calendario */}
          <main className="lg:col-span-3">
            <div className="bg-white rounded-2xl shadow p-3 md:p-4">
              <FullCalendar
                ref={calendarRef}
                plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, listPlugin]}
                headerToolbar={{
                  left: "prev,next today",
                  center: "title",
                  right: "dayGridMonth,timeGridWeek,timeGridDay,listWeek",
                }}
                initialView="dayGridMonth"
                locales={[esLocale]}
                locale="es"
                selectable={true}
                selectMirror={true}
                select={handleSelect}
                editable={true}
                eventChange={handleEventChange}
                eventClick={handleEventClick}
                events={displayedEvents}
                eventContent={eventContent}
                height="auto"
                nowIndicator={true}
                slotMinTime="06:00:00"
                slotMaxTime="22:00:00"
              />
            </div>
          </main>
        </div>

        <footer className="mt-6 text-xs text-gray-500">
          <p>
            Los datos se guardan en tu navegador (localStorage). Para compartir en tiempo real entre
            equipos/usuarios necesitarás un pequeño backend (p. ej., Firebase o una API propia).
          </p>
        </footer>
      </div>
    </div>
  );
}
