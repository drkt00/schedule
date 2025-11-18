import api from "./client";

export interface PushConfigResponse {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushScope {
  groupId?: string | null;
  teacherId?: string | null;
}

export const fetchPushConfig = async () => {
  const { data } = await api.get<PushConfigResponse>("/notifications/config");
  return data;
};

export const subscribeToScheduleUpdates = async (
  subscription: PushSubscription,
  scope?: PushScope
) => {
  const body: { subscription: ReturnType<PushSubscription["toJSON"]>; scope?: PushScope } = {
    subscription: subscription.toJSON()
  };

  if (scope) {
    body.scope = scope;
  }
  await api.post("/notifications/subscribe", body);
};

export const unsubscribeFromScheduleUpdates = async (endpoint: string) => {
  await api.post("/notifications/unsubscribe", { endpoint });
};
