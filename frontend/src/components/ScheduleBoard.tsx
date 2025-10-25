import { Fragment, type FC, useMemo } from "react";
import { useDrop, type DropTargetMonitor } from "react-dnd";
import ScheduleCard from "./ScheduleCard";
import type { ScheduleEntry, TimeSlot, WeekVariant } from "../types";
import { WEEK_VARIANT_LABEL } from "../types";
import { DND_TYPE } from "../constants/dnd";

const daysOfWeek: Array<{ value: number; label: string }> = [
  { value: 0, label: "Пн" },
  { value: 1, label: "Вт" },
  { value: 2, label: "Ср" },
  { value: 3, label: "Чт" },
  { value: 4, label: "Пт" }
];

interface ScheduleBoardProps {
  entries: ScheduleEntry[];
  timeSlots: TimeSlot[];
  weekType: WeekVariant;
  onMove: (id: number, dayOfWeek: number, timeSlot: TimeSlot, weekType: WeekVariant) => void;
  onEdit: (entry: ScheduleEntry) => void;
  onDelete: (id: number) => void;
}

const ScheduleBoard = ({
  entries,
  timeSlots,
  weekType,
  onMove,
  onEdit,
  onDelete
}: ScheduleBoardProps) => {
  const grouped = useMemo(() => {
    const map = new Map<string, ScheduleEntry[]>();
    entries.forEach((entry) => {
      const key = `${weekType}-${entry.dayOfWeek}-${entry.timeSlot}`;
      const current = map.get(key) ?? [];
      current.push(entry);
      map.set(key, current);
    });
    return map;
  }, [entries, weekType]);

  return (
    <div className="schedule-board" aria-label={WEEK_VARIANT_LABEL[weekType]}>
      <h2 className="schedule-board__title">{WEEK_VARIANT_LABEL[weekType]}</h2>
      <div
        className="schedule-grid"
        style={{
          gridTemplateColumns: `128px repeat(${daysOfWeek.length}, minmax(168px, 1fr))`
        }}
      >
        <div className="grid-header">Час</div>
        {daysOfWeek.map((day) => (
          <div key={day.value} className="grid-header">
            {day.label}
          </div>
        ))}
        {timeSlots.map((slot, index) => (
          <Fragment key={`${weekType}-${slot}`}>
            <div className="grid-time">
              <span className="grid-time__index">{`${index + 1} пара`}</span>
              <span className="grid-time__slot">{slot}</span>
            </div>
            {daysOfWeek.map((day) => (
              <ScheduleDropZone
                key={`${weekType}-${day.value}-${slot}`}
                dayOfWeek={day.value}
                timeSlot={slot}
                weekType={weekType}
                entries={grouped.get(`${weekType}-${day.value}-${slot}`) ?? []}
                onMove={onMove}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
};

interface ScheduleDropZoneProps {
  dayOfWeek: number;
  timeSlot: TimeSlot;
  weekType: WeekVariant;
  entries: ScheduleEntry[];
  onMove: (id: number, dayOfWeek: number, timeSlot: TimeSlot, weekType: WeekVariant) => void;
  onEdit: (entry: ScheduleEntry) => void;
  onDelete: (id: number) => void;
}

type DragItem = { id: number };

const ScheduleDropZone: FC<ScheduleDropZoneProps> = ({
  dayOfWeek,
  timeSlot,
  weekType,
  entries,
  onMove,
  onEdit,
  onDelete
}: ScheduleDropZoneProps) => {
  const [{ isOver }, dropRef] = useDrop<DragItem, void, { isOver: boolean }>(
    () => ({
      accept: DND_TYPE,
      drop: (item: DragItem) => {
        onMove(item.id, dayOfWeek, timeSlot, weekType);
      },
      collect: (monitor: DropTargetMonitor<DragItem, void>) => ({
        isOver: monitor.isOver()
      })
    }),
    [dayOfWeek, timeSlot, weekType, onMove]
  );

  const isEmpty = entries.length === 0;

  return (
    <div
      ref={dropRef}
      className={`grid-cell ${isOver ? "dropping" : ""} ${isEmpty ? "grid-cell--empty" : ""}`}
    >
      {entries.map((entry) => (
        <ScheduleCard
          key={entry.id}
          entry={entry}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
};

export default ScheduleBoard;
