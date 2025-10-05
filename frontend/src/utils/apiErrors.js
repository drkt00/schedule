import { isAxiosError } from "axios";
const isConflictArray = (value) => {
    return (Array.isArray(value) &&
        value.every((item) => item !== null &&
            typeof item === "object" &&
            "teacherId" in item &&
            "timeSlot" in item &&
            "weekType" in item));
};
export const parseApiError = (error, fallbackMessage) => {
    if (isAxiosError(error)) {
        const status = error.response?.status;
        const data = error.response?.data;
        const conflicts = data?.conflicts;
        return {
            message: data?.message ?? fallbackMessage,
            status,
            conflicts: isConflictArray(conflicts) ? conflicts : undefined
        };
    }
    if (error instanceof Error) {
        return { message: error.message };
    }
    return { message: fallbackMessage };
};
