import type { ScheduleEntry } from "@/types";

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
};

export type AppTabParamList = {
  StudentSchedule: undefined;
  TeacherSchedule: undefined;
  AdminSchedule: undefined;
  ChangeRequests: undefined;
  Directory: undefined;
  Profile: undefined;
};

export type RootStackParamList = {
  Tabs: undefined;
  ChangeRequestForm: { entry: ScheduleEntry };
  ScheduleEntryForm: {
    groupId: string;
    entry?: ScheduleEntry;
  };
};
