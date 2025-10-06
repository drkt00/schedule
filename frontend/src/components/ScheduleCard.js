import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useDrag } from "react-dnd";
import { LESSON_TYPE_LABEL, WEEK_VARIANT_LABEL } from "../types";
import { DND_TYPE } from "../constants/dnd";
const ScheduleCard = ({ entry, onEdit, onDelete }) => {
    const [{ isDragging }, dragRef] = useDrag(() => ({
        type: DND_TYPE,
        item: { id: entry.id },
        collect: (monitor) => ({
            isDragging: monitor.isDragging()
        })
    }), [entry.id]);
    const hasSubgroups = Boolean(entry.subgroups && entry.subgroups.length > 0);
    return (_jsxs("div", { ref: dragRef, className: `schedule-card ${isDragging ? "dragging" : ""}`, children: [hasSubgroups ? (_jsxs("div", { className: "schedule-card__group-label", "aria-label": `Розклад групи ${entry.groupId}`, children: ["\u0413\u0440\u0443\u043F\u0430: ", _jsx("strong", { children: entry.groupId })] })) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "schedule-card__title", children: [entry.subject, entry.isStreamLecture && _jsx("span", { className: "stream-badge", children: "\u041F\u043E\u0442\u0456\u043A" })] }), _jsxs("div", { className: "schedule-card__meta schedule-card__meta--summary", children: [_jsxs("span", { children: ["\u0413\u0440\u0443\u043F\u0430: ", entry.groupId] }), _jsxs("span", { children: ["\u0422\u0438\u0436\u0434\u0435\u043D\u044C: ", WEEK_VARIANT_LABEL[entry.weekType]] }), _jsxs("span", { children: ["\u0422\u0438\u043F: ", LESSON_TYPE_LABEL[entry.lessonType]] })] })] })), hasSubgroups ? (_jsx("div", { className: "schedule-card__subgroups", children: entry.subgroups.map((subgroup, index) => {
                    const colorClass = index % 3 === 1
                        ? "schedule-card__subgroup--accent-green"
                        : index % 3 === 2
                            ? "schedule-card__subgroup--accent-purple"
                            : "schedule-card__subgroup--accent-orange";
                    return (_jsxs("div", { className: `schedule-card__subgroup ${colorClass}`, "aria-label": `Підгрупа ${subgroup.name}`, children: [_jsx("div", { className: "schedule-card__subgroup-name", children: subgroup.name }), _jsxs("div", { className: "schedule-card__subgroup-meta", children: [_jsxs("span", { children: ["\u041F\u0440\u0435\u0434\u043C\u0435\u0442: ", subgroup.subject] }), _jsxs("span", { children: ["\u0422\u0438\u043F: ", LESSON_TYPE_LABEL[subgroup.lessonType]] }), _jsxs("span", { children: ["\u0412\u0438\u043A\u043B\u0430\u0434\u0430\u0447: ", subgroup.teacherName ?? subgroup.teacherId] }), _jsxs("span", { children: ["\u0410\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F: ", subgroup.classroom] })] })] }, subgroup.name));
                }) })) : (_jsxs("div", { className: "schedule-card__meta", children: [_jsxs("span", { children: ["\u0412\u0438\u043A\u043B\u0430\u0434\u0430\u0447: ", entry.teacherName ?? entry.teacherId] }), _jsxs("span", { children: ["\u0410\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F: ", entry.classroom] })] })), _jsxs("div", { className: "schedule-card__actions", children: [_jsx("button", { className: "btn btn--primary", onClick: () => onEdit(entry), children: "\u0420\u0435\u0434\u0430\u0433\u0443\u0432\u0430\u0442\u0438" }), _jsx("button", { className: "btn btn--danger-strong", onClick: () => onDelete(entry.id), children: "\u0412\u0438\u0434\u0430\u043B\u0438\u0442\u0438" })] })] }));
};
export default ScheduleCard;
