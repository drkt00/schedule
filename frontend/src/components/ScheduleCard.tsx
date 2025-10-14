import { useEffect, useState } from "react";
import { useDrag, type DragSourceMonitor } from "react-dnd";
import type { ScheduleEntry } from "../types";
import { LESSON_TYPE_LABEL, WEEK_VARIANT_LABEL } from "../types";
import { DND_TYPE } from "../constants/dnd";

interface ScheduleCardProps {
  entry: ScheduleEntry;
  onEdit: (entry: ScheduleEntry) => void;
  onDelete: (id: number) => void;
}

const ScheduleCard = ({ entry, onEdit, onDelete }: ScheduleCardProps) => {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [{ isDragging }, dragRef] = useDrag<{ id: number }, void, { isDragging: boolean }>(
    () => ({
      type: DND_TYPE,
      item: { id: entry.id },
      collect: (monitor: DragSourceMonitor<{ id: number }>) => ({
        isDragging: monitor.isDragging()
      })
    }),
    [entry.id]
  );

  useEffect(() => {
    setConfirmingDelete(false);
  }, [entry.id]);

  const hasSubgroups = Boolean(entry.subgroups && entry.subgroups.length > 0);

  return (
    <div ref={dragRef} className={`schedule-card ${isDragging ? "dragging" : ""}`}>
      {hasSubgroups ? (
        <div className="schedule-card__group-label" aria-label={`Розклад групи ${entry.groupId}`}>
          Група: <strong>{entry.groupId}</strong>
        </div>
      ) : (
        <>
          <div className="schedule-card__title">
            {entry.subject}
            {entry.isStreamLecture && <span className="stream-badge">Потік</span>}
          </div>
          <div className="schedule-card__meta schedule-card__meta--summary">
            <span>Група: {entry.groupId}</span>
            <span>Тиждень: {WEEK_VARIANT_LABEL[entry.weekType]}</span>
            <span>Тип: {LESSON_TYPE_LABEL[entry.lessonType]}</span>
          </div>
        </>
      )}

      {hasSubgroups ? (
        <div className="schedule-card__subgroups">
          {entry.subgroups!.map((subgroup, index) => {
            const colorClass = index % 3 === 1
              ? "schedule-card__subgroup--accent-green"
              : index % 3 === 2
              ? "schedule-card__subgroup--accent-purple"
              : "schedule-card__subgroup--accent-orange";

            return (
              <div
                key={subgroup.name}
                className={`schedule-card__subgroup ${colorClass}`}
                aria-label={`Підгрупа ${subgroup.name}`}
              >
              <div className="schedule-card__subgroup-name">{subgroup.name}</div>
              <div className="schedule-card__subgroup-meta">
                <span>Предмет: {subgroup.subject}</span>
                <span>Тип: {LESSON_TYPE_LABEL[subgroup.lessonType]}</span>
                <span>Викладач: {subgroup.teacherName ?? subgroup.teacherId}</span>
                <span>Аудиторія: {subgroup.classroom}</span>
              </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="schedule-card__meta">
          <span>Викладач: {entry.teacherName ?? entry.teacherId}</span>
          <span>Аудиторія: {entry.classroom}</span>
        </div>
      )}
      <div className="schedule-card__actions">
        <button className="btn btn--primary" onClick={() => onEdit(entry)}>Редагувати</button>
        {confirmingDelete ? (
          <div className="schedule-card__confirm">
            <button
              className="btn btn--danger-strong"
              onClick={() => {
                onDelete(entry.id);
                setConfirmingDelete(false);
              }}
            >
              Підтвердити
            </button>
            <button className="btn btn--ghost" onClick={() => setConfirmingDelete(false)}>
              Скасувати
            </button>
          </div>
        ) : (
          <button className="btn btn--danger-strong" onClick={() => setConfirmingDelete(true)}>
            Видалити
          </button>
        )}
      </div>
    </div>
  );
};

export default ScheduleCard;
