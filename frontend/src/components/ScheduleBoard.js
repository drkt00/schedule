import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Fragment, useMemo } from "react";
import { useDrop } from "react-dnd";
import ScheduleCard from "./ScheduleCard";
import { WEEK_VARIANT_LABEL } from "../types";
import { DND_TYPE } from "../constants/dnd";
const daysOfWeek = [
    { value: 0, label: "Пн" },
    { value: 1, label: "Вт" },
    { value: 2, label: "Ср" },
    { value: 3, label: "Чт" },
    { value: 4, label: "Пт" }
];
const ScheduleBoard = ({ entries, timeSlots, weekType, onMove, onEdit, onDelete }) => {
    const grouped = useMemo(() => {
        const map = new Map();
        entries.forEach((entry) => {
            const key = `${weekType}-${entry.dayOfWeek}-${entry.timeSlot}`;
            const current = map.get(key) ?? [];
            current.push(entry);
            map.set(key, current);
        });
        return map;
    }, [entries, weekType]);
    return (_jsxs("div", { className: "schedule-board", "aria-label": WEEK_VARIANT_LABEL[weekType], children: [_jsx("h2", { className: "schedule-board__title", children: WEEK_VARIANT_LABEL[weekType] }), _jsxs("div", { className: "schedule-grid", style: { gridTemplateColumns: `150px repeat(${daysOfWeek.length}, 1fr)` }, children: [_jsx("div", { className: "grid-header", children: "\u0427\u0430\u0441" }), daysOfWeek.map((day) => (_jsx("div", { className: "grid-header", children: day.label }, day.value))), timeSlots.map((slot, index) => (_jsxs(Fragment, { children: [_jsx("div", { className: "grid-time", children: `${index + 1} пара — ${slot}` }), daysOfWeek.map((day) => (_jsx(ScheduleDropZone, { dayOfWeek: day.value, timeSlot: slot, weekType: weekType, entries: grouped.get(`${weekType}-${day.value}-${slot}`) ?? [], onMove: onMove, onEdit: onEdit, onDelete: onDelete }, `${weekType}-${day.value}-${slot}`)))] }, `${weekType}-${slot}`)))] })] }));
};
const ScheduleDropZone = ({ dayOfWeek, timeSlot, weekType, entries, onMove, onEdit, onDelete }) => {
    const [{ isOver }, dropRef] = useDrop(() => ({
        accept: DND_TYPE,
        drop: (item) => {
            onMove(item.id, dayOfWeek, timeSlot, weekType);
        },
        collect: (monitor) => ({
            isOver: monitor.isOver()
        })
    }), [dayOfWeek, timeSlot, weekType, onMove]);
    const isEmpty = entries.length === 0;
    return (_jsx("div", { ref: dropRef, className: `grid-cell ${isOver ? "dropping" : ""} ${isEmpty ? "grid-cell--empty" : ""}`, children: entries.map((entry) => (_jsx(ScheduleCard, { entry: entry, onEdit: onEdit, onDelete: onDelete }, entry.id))) }));
};
export default ScheduleBoard;
