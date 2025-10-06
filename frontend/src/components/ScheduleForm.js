import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { LESSON_TYPE_LABEL, LESSON_TYPES, TIME_SLOTS, WEEK_VARIANT_LABEL, WEEK_VARIANTS } from "../types";
import { fetchGroupSubgroups } from "../api/schedule";
import { fetchGroups, fetchSubjects, searchTeachers } from "../api/meta";
import { describeScheduleConflict } from "../utils/conflicts";
const dayOptions = [
    { value: 0, label: "Понеділок" },
    { value: 1, label: "Вівторок" },
    { value: 2, label: "Середа" },
    { value: 3, label: "Четвер" },
    { value: 4, label: "П'ятниця" }
];
const timeSlotOptions = TIME_SLOTS.map((value, index) => ({
    value,
    label: `${index + 1} пара — ${value}`
}));
const weekVariantOptions = WEEK_VARIANTS.map((value) => ({
    value,
    label: WEEK_VARIANT_LABEL[value]
}));
const lessonTypeOptions = LESSON_TYPES.map((value) => ({
    value,
    label: LESSON_TYPE_LABEL[value]
}));
const TEACHER_THROTTLE_MS = 400;
const defaultState = {
    groupId: "",
    subject: "",
    teacherId: "",
    classroom: "",
    dayOfWeek: 0,
    timeSlot: TIME_SLOTS[0],
    weekType: WEEK_VARIANTS[0],
    lessonType: LESSON_TYPES[0],
    subgroups: null
};
const createSubgroupTemplates = (payload, definitions, existing) => definitions.map((definition, index) => {
    const existingItem = existing?.[index];
    const defaultLessonType = LESSON_TYPES[Math.min(index, LESSON_TYPES.length - 1)];
    const lessonType = existingItem?.lessonType ?? (index === 0 ? payload.lessonType : defaultLessonType);
    return {
        name: definition.name,
        subject: existingItem?.subject ?? (index === 0 ? payload.subject : ""),
        teacherId: existingItem?.teacherId ?? (index === 0 ? payload.teacherId : ""),
        classroom: existingItem?.classroom ?? (index === 0 ? payload.classroom : ""),
        lessonType
    };
});
const ScheduleForm = ({ isOpen, onClose, onSubmit, initialData, errorMessage, conflicts }) => {
    const [formState, setFormState] = useState({ ...defaultState });
    const [isSplit, setIsSplit] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [subgroupOptions, setSubgroupOptions] = useState([]);
    const [isLoadingSubgroups, setIsLoadingSubgroups] = useState(false);
    const [subgroupError, setSubgroupError] = useState(null);
    const [groupOptions, setGroupOptions] = useState([]);
    const [allowOverlap, setAllowOverlap] = useState(false);
    const [isStreamLecture, setIsStreamLecture] = useState(false);
    const [subjectOptions, setSubjectOptions] = useState([]);
    const [teacherOptions, setTeacherOptions] = useState([]);
    const groupListId = `${useId()}-groups`;
    const subjectListId = `${useId()}-subjects`;
    const teacherListId = `${useId()}-teachers`;
    const teacherThrottleRef = useRef({ timeoutId: null, lastCall: 0, pending: null });
    const lastTeacherQueryRef = useRef("");
    const teacherValueRef = useRef(formState.teacherId);
    const resolveSubjectLessonType = useCallback((subjectName) => {
        const normalized = subjectName.trim().toLowerCase();
        if (!normalized) {
            return undefined;
        }
        const match = subjectOptions.find((subject) => subject.name.toLowerCase() === normalized);
        return match?.defaultLessonType;
    }, [subjectOptions]);
    const fetchTeacherOptions = useCallback(async (query) => {
        const normalized = query.trim();
        lastTeacherQueryRef.current = normalized;
        try {
            const data = await searchTeachers(normalized);
            if (lastTeacherQueryRef.current === normalized) {
                setTeacherOptions(data);
            }
        }
        catch (error) {
            console.error("Teacher lookup failed", error);
        }
    }, []);
    const queueTeacherFetch = useCallback((query) => {
        const state = teacherThrottleRef.current;
        state.pending = query;
        const now = Date.now();
        const remaining = TEACHER_THROTTLE_MS - (now - state.lastCall);
        const invoke = () => {
            state.lastCall = Date.now();
            const pendingQuery = state.pending ?? "";
            state.pending = null;
            state.timeoutId = null;
            void fetchTeacherOptions(pendingQuery);
        };
        if (remaining <= 0) {
            if (state.timeoutId) {
                clearTimeout(state.timeoutId);
                state.timeoutId = null;
            }
            invoke();
        }
        else if (!state.timeoutId) {
            state.timeoutId = setTimeout(invoke, remaining);
        }
    }, [fetchTeacherOptions]);
    const handleSubjectInput = useCallback((value) => {
        const defaultType = resolveSubjectLessonType(value);
        const trimmed = value.trim();
        if (trimmed.length > 0) {
            const normalized = trimmed.toLowerCase();
            setSubjectOptions((prev) => {
                if (prev.some((subject) => subject.name.toLowerCase() === normalized)) {
                    return prev;
                }
                const lessonType = defaultType ?? formState.lessonType;
                return [...prev, { name: trimmed, defaultLessonType: lessonType }];
            });
        }
        setFormState((prev) => ({
            ...prev,
            subject: value,
            ...(defaultType ? { lessonType: defaultType } : {})
        }));
    }, [formState.lessonType, resolveSubjectLessonType]);
    const handleTeacherInput = useCallback((value) => {
        setFormState((prev) => ({
            ...prev,
            teacherId: value
        }));
        queueTeacherFetch(value);
    }, [queueTeacherFetch]);
    useEffect(() => {
        if (initialData) {
            const { id: _id, ...rest } = initialData;
            setFormState({
                ...defaultState,
                ...rest,
                lessonType: rest.lessonType ?? defaultState.lessonType,
                subgroups: initialData.subgroups && initialData.subgroups.length === 2
                    ? initialData.subgroups.map((subgroup, index) => ({
                        ...subgroup,
                        lessonType: subgroup.lessonType ?? LESSON_TYPES[Math.min(index, LESSON_TYPES.length - 1)]
                    }))
                    : null
            });
            setIsSplit(Boolean(initialData.subgroups && initialData.subgroups.length === 2));
            setAllowOverlap(Boolean(initialData.allowClassroomOverlap));
            setIsStreamLecture(Boolean(initialData.isStreamLecture));
            queueTeacherFetch(rest.teacherId ?? "");
        }
        else {
            setFormState({ ...defaultState });
            setIsSplit(false);
            queueTeacherFetch("");
        }
    }, [initialData, queueTeacherFetch]);
    useEffect(() => {
        teacherValueRef.current = formState.teacherId;
    }, [formState.teacherId]);
    useEffect(() => {
        if (!isOpen) {
            return;
        }
        let cancelled = false;
        const loadMetadata = async () => {
            try {
                const [groups, subjects] = await Promise.all([fetchGroups(), fetchSubjects()]);
                if (!cancelled) {
                    // if host provided pre-fetched groups via props, merge them
                    const provided = ScheduleForm.props?.allGroups ?? [];
                    setGroupOptions(provided && provided.length > 0 ? provided : groups);
                    setSubjectOptions(subjects);
                }
            }
            catch (error) {
                console.error("Metadata load failed", error);
            }
        };
        void loadMetadata();
        return () => {
            cancelled = true;
        };
    }, [isOpen]);
    useEffect(() => {
        if (isOpen) {
            queueTeacherFetch(teacherValueRef.current);
        }
        else {
            setTeacherOptions([]);
        }
    }, [isOpen, queueTeacherFetch]);
    useEffect(() => {
        return () => {
            const timeoutId = teacherThrottleRef.current.timeoutId;
            if (timeoutId) {
                clearTimeout(timeoutId);
            }
        };
    }, []);
    useEffect(() => {
        const groupId = formState.groupId.trim();
        if (!groupId) {
            setSubgroupOptions([]);
            setSubgroupError(null);
            setIsSplit(false);
            setFormState((prev) => ({ ...prev, subgroups: null }));
            return;
        }
        let cancelled = false;
        setIsLoadingSubgroups(true);
        setSubgroupError(null);
        fetchGroupSubgroups(groupId)
            .then((definitions) => {
            if (cancelled) {
                return;
            }
            setSubgroupOptions(definitions);
            if (definitions.length === 0) {
                setSubgroupError("Для цієї групи не налаштовано підгрупи.");
                setIsSplit(false);
                setFormState((prev) => ({ ...prev, subgroups: null }));
            }
            else {
                setSubgroupError(null);
                if (isSplit) {
                    setFormState((prev) => {
                        const nextSubgroups = createSubgroupTemplates(prev, definitions, prev.subgroups);
                        const primary = nextSubgroups[0];
                        return {
                            ...prev,
                            lessonType: primary?.lessonType ?? prev.lessonType,
                            subgroups: nextSubgroups
                        };
                    });
                }
            }
        })
            .catch(() => {
            if (cancelled) {
                return;
            }
            setSubgroupOptions([]);
            setSubgroupError("Не вдалося завантажити підгрупи");
            setIsSplit(false);
            setFormState((prev) => ({ ...prev, subgroups: null }));
        })
            .finally(() => {
            if (!cancelled) {
                setIsLoadingSubgroups(false);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [formState.groupId, isSplit]);
    if (!isOpen) {
        return null;
    }
    const handleSplitToggle = (checked) => {
        if (checked) {
            if (subgroupOptions.length === 0) {
                setSubgroupError("Для цієї групи не знайдено підгруп, неможливо розділити.");
                return;
            }
            setSubgroupError(null);
            setIsSplit(true);
            setFormState((prev) => {
                const nextSubgroups = createSubgroupTemplates(prev, subgroupOptions, prev.subgroups);
                const primary = nextSubgroups[0];
                return {
                    ...prev,
                    subject: primary.subject,
                    teacherId: primary.teacherId,
                    classroom: primary.classroom,
                    lessonType: primary.lessonType,
                    subgroups: nextSubgroups
                };
            });
        }
        else {
            setIsSplit(false);
            setFormState((prev) => ({ ...prev, subgroups: null }));
        }
    };
    const handleSubgroupChange = (index, key, value) => {
        if (key === "subject" && typeof value === "string") {
            const trimmed = value.trim();
            if (trimmed.length > 0) {
                const normalized = trimmed.toLowerCase();
                setSubjectOptions((prev) => {
                    if (prev.some((subject) => subject.name.toLowerCase() === normalized)) {
                        return prev;
                    }
                    return [...prev, { name: trimmed, defaultLessonType: formState.lessonType }];
                });
            }
        }
        setFormState((prev) => {
            if (!prev.subgroups) {
                return prev;
            }
            let appliedSubjectLessonType;
            const nextSubgroups = prev.subgroups.map((item, itemIndex) => {
                if (itemIndex !== index) {
                    return item;
                }
                const updated = { ...item, [key]: value };
                if (key === "subject") {
                    const defaultType = resolveSubjectLessonType(value);
                    if (defaultType) {
                        updated.lessonType = defaultType;
                        if (itemIndex === 0) {
                            appliedSubjectLessonType = defaultType;
                        }
                    }
                }
                return updated;
            });
            const baseUpdates = {};
            if (index === 0) {
                if (key === "subject")
                    baseUpdates.subject = value;
                if (key === "teacherId")
                    baseUpdates.teacherId = value;
                if (key === "classroom")
                    baseUpdates.classroom = value;
                if (key === "lessonType")
                    baseUpdates.lessonType = value;
                if (appliedSubjectLessonType)
                    baseUpdates.lessonType = appliedSubjectLessonType;
            }
            return {
                ...prev,
                ...baseUpdates,
                subgroups: nextSubgroups
            };
        });
    };
    const buildPayload = () => {
        const activeSubgroups = isSplit && subgroupOptions.length > 0
            ? formState.subgroups ?? createSubgroupTemplates(formState, subgroupOptions)
            : null;
        const primary = activeSubgroups?.[0];
        return {
            ...formState,
            subject: primary ? primary.subject : formState.subject,
            teacherId: primary ? primary.teacherId : formState.teacherId,
            classroom: primary ? primary.classroom : formState.classroom,
            lessonType: primary ? primary.lessonType : formState.lessonType,
            subgroups: isSplit ? activeSubgroups : null,
            allowClassroomOverlap: allowOverlap ? true : undefined,
            isStreamLecture: isStreamLecture ? true : undefined
        };
    };
    const submit = async (mode) => {
        if (isSubmitting) {
            return;
        }
        if (isSplit &&
            subgroupOptions.length > 0 &&
            (!formState.subgroups || formState.subgroups.length !== subgroupOptions.length)) {
            setFormState((prev) => {
                const nextSubgroups = createSubgroupTemplates(prev, subgroupOptions, prev.subgroups);
                const primary = nextSubgroups[0];
                return {
                    ...prev,
                    lessonType: primary?.lessonType ?? prev.lessonType,
                    subgroups: nextSubgroups
                };
            });
            return;
        }
        const payload = buildPayload();
        setIsSubmitting(true);
        try {
            await onSubmit(payload, initialData?.id, mode);
        }
        finally {
            setIsSubmitting(false);
        }
    };
    const handleFormSubmit = (event) => {
        event.preventDefault();
        void submit("current");
    };
    const subgroupValues = isSplit && subgroupOptions.length > 0
        ? formState.subgroups ?? createSubgroupTemplates(formState, subgroupOptions)
        : [];
    return (_jsx("div", { className: "modal-overlay", role: "dialog", "aria-modal": "true", children: _jsxs("div", { className: "modal", children: [_jsxs("div", { className: "modal-header", children: [_jsx("h2", { children: initialData ? "Редагувати пару" : "Нова пара" }), _jsx("button", { className: "btn btn--ghost", onClick: onClose, "aria-label": "\u0417\u0430\u043A\u0440\u0438\u0442\u0438", children: "\u2715" })] }), _jsx("datalist", { id: groupListId, children: groupOptions.map((group) => (_jsx("option", { value: group.code, label: group.displayName }, group.code))) }), _jsx("datalist", { id: subjectListId, children: subjectOptions.map((subject) => (_jsx("option", { value: subject.name }, subject.name))) }), _jsx("datalist", { id: teacherListId, children: teacherOptions.map((teacher) => (_jsx("option", { value: teacher.username, label: teacher.fullName
                            ? `${teacher.fullName} (${teacher.username})`
                            : teacher.username }, teacher.username))) }), errorMessage && (_jsxs("div", { className: "form-error-block", role: "alert", children: [_jsx("p", { className: "form-error form-error--standalone", children: errorMessage }), conflicts && conflicts.length > 0 && (_jsx("ul", { className: "form-conflict-list", children: conflicts.map((conflict, index) => (_jsx("li", { children: describeScheduleConflict(conflict) }, `${conflict.entryId}-${conflict.type}-${conflict.subgroupName ?? "main"}-${index}`))) }))] })), _jsxs("form", { className: "modal-form", onSubmit: handleFormSubmit, children: [_jsxs("label", { children: ["\u0413\u0440\u0443\u043F\u0430", _jsx("input", { type: "text", list: groupListId, value: formState.groupId, onChange: (event) => setFormState({ ...formState, groupId: event.target.value }), required: true })] }), _jsxs("label", { className: "checkbox-field", children: [_jsx("input", { type: "checkbox", checked: isSplit, disabled: isLoadingSubgroups, onChange: (event) => handleSplitToggle(event.target.checked) }), _jsx("span", { children: "\u0420\u043E\u0437\u0434\u0456\u043B\u0438\u0442\u0438 \u043D\u0430 2 \u043F\u0456\u0434\u0433\u0440\u0443\u043F\u0438" })] }), isLoadingSubgroups && _jsx("p", { className: "form-hint", children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0443\u0454\u043C\u043E \u043F\u0456\u0434\u0433\u0440\u0443\u043F\u0438\u2026" }), subgroupError && _jsx("p", { className: "form-error", children: subgroupError }), !isSplit && (_jsxs(_Fragment, { children: [_jsxs("label", { children: ["\u041F\u0440\u0435\u0434\u043C\u0435\u0442", _jsx("input", { type: "text", list: subjectListId, value: formState.subject, onChange: (event) => handleSubjectInput(event.target.value), required: true })] }), _jsxs("label", { children: ["\u0412\u0438\u043A\u043B\u0430\u0434\u0430\u0447", _jsx("input", { type: "text", list: teacherListId, value: formState.teacherId, onChange: (event) => handleTeacherInput(event.target.value), required: true })] }), _jsxs("label", { children: ["\u0410\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F", _jsx("input", { type: "text", value: formState.classroom, onChange: (event) => setFormState({ ...formState, classroom: event.target.value }), required: true })] })] })), isSplit && (_jsx("div", { className: "subgroup-sections", children: subgroupValues.map((subgroup, index) => (_jsxs("fieldset", { className: "subgroup-section", children: [_jsxs("legend", { children: ["\u041F\u0456\u0434\u0433\u0440\u0443\u043F\u0430 ", index + 1, ": ", subgroupOptions[index]?.name ?? subgroup.name ?? `№${index + 1}`] }), _jsxs("label", { children: ["\u041F\u0440\u0435\u0434\u043C\u0435\u0442", _jsx("input", { type: "text", list: subjectListId, value: subgroup.subject, onChange: (event) => handleSubgroupChange(index, "subject", event.target.value), required: true })] }), _jsxs("label", { children: ["\u0422\u0438\u043F \u0437\u0430\u043D\u044F\u0442\u0442\u044F", _jsx("select", { value: subgroup.lessonType, onChange: (event) => handleSubgroupChange(index, "lessonType", event.target.value), children: lessonTypeOptions.map((option) => (_jsx("option", { value: option.value, children: option.label }, option.value))) })] }), _jsxs("label", { children: ["\u0412\u0438\u043A\u043B\u0430\u0434\u0430\u0447", _jsx("input", { type: "text", list: teacherListId, value: subgroup.teacherId, onChange: (event) => {
                                                    const nextValue = event.target.value;
                                                    handleSubgroupChange(index, "teacherId", nextValue);
                                                    queueTeacherFetch(nextValue);
                                                }, required: true })] }), _jsxs("label", { children: ["\u0410\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F", _jsx("input", { type: "text", value: subgroup.classroom, onChange: (event) => handleSubgroupChange(index, "classroom", event.target.value), required: true })] })] }, subgroup.name || index))) })), !isSplit && (_jsxs("label", { children: ["\u0422\u0438\u043F \u0437\u0430\u043D\u044F\u0442\u0442\u044F", _jsx("select", { value: formState.lessonType, onChange: (event) => setFormState({ ...formState, lessonType: event.target.value }), children: lessonTypeOptions.map((option) => (_jsx("option", { value: option.value, children: option.label }, option.value))) })] })), _jsxs("label", { children: ["\u0414\u0435\u043D\u044C \u0442\u0438\u0436\u043D\u044F", _jsx("select", { value: formState.dayOfWeek, onChange: (event) => setFormState({ ...formState, dayOfWeek: Number(event.target.value) }), children: dayOptions.map((option) => (_jsx("option", { value: option.value, children: option.label }, option.value))) })] }), _jsxs("label", { children: ["\u0427\u0430\u0441\u043E\u0432\u0438\u0439 \u0441\u043B\u043E\u0442", _jsx("select", { value: formState.timeSlot, onChange: (event) => setFormState({ ...formState, timeSlot: event.target.value }), children: timeSlotOptions.map((option) => (_jsx("option", { value: option.value, children: option.label }, option.value))) })] }), _jsxs("label", { children: ["\u0422\u0438\u043F \u0442\u0438\u0436\u043D\u044F", _jsx("select", { value: formState.weekType, onChange: (event) => setFormState({ ...formState, weekType: event.target.value }), children: weekVariantOptions.map((option) => (_jsx("option", { value: option.value, children: option.label }, option.value))) })] }), _jsxs("div", { className: "modal-actions", children: [(ScheduleForm.props?.currentUserRole ?? null) === "dean" && (_jsxs("label", { className: "checkbox-field", children: [_jsx("input", { type: "checkbox", checked: allowOverlap, onChange: (e) => setAllowOverlap(e.target.checked) }), _jsx("span", { children: "\u0414\u043E\u0437\u0432\u043E\u043B\u0438\u0442\u0438 \u043A\u0456\u043B\u044C\u043A\u043E\u043C \u0433\u0440\u0443\u043F\u0430\u043C \u043E\u0434\u043D\u0443 \u0430\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044E (\u0434\u0435\u043A\u0430\u043D\u0430\u0442)" })] })), _jsxs("label", { className: "checkbox-field", children: [_jsx("input", { type: "checkbox", checked: isStreamLecture, onChange: (e) => setIsStreamLecture(e.target.checked) }), _jsx("span", { children: "\u041F\u043E\u0442\u043E\u043A\u043E\u0432\u0430 \u043B\u0435\u043A\u0446\u0456\u044F" })] }), _jsx("button", { type: "button", className: "btn btn--ghost", onClick: onClose, disabled: isSubmitting, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" }), _jsxs("div", { className: "action-buttons", children: [_jsx("button", { type: "button", className: "btn btn--primary", onClick: () => void submit("current"), disabled: isSubmitting, children: isSubmitting ? "Зберігаю..." : "Зберегти: тільки на цей варіант" }), _jsx("button", { type: "button", className: "btn btn--primary", onClick: () => void submit("following"), disabled: isSubmitting, children: isSubmitting ? "Зберігаю..." : "Зберегти: для всіх наступних" })] })] })] })] }) }));
};
export default ScheduleForm;
