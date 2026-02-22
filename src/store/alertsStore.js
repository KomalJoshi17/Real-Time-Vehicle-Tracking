import { create } from 'zustand'

let alertSequence = 1
const autoDismissTimeouts = new Map()

const clearAutoDismissTimeout = (alertId) => {
  const timeoutId = autoDismissTimeouts.get(alertId)
  if (!timeoutId) {
    return
  }

  window.clearTimeout(timeoutId)
  autoDismissTimeouts.delete(alertId)
}

const makeAlert = ({ type, message, vehicleId, driverName }) => ({
  id: `ALERT-${alertSequence++}`,
  type,
  message,
  vehicleId,
  driverName,
  timestamp: Date.now(),
  read: false,
  acknowledged: false,
})

const useAlertsStore = create((set) => ({
  alerts: [],
  handledAlerts: [],
  addAlert: (payload) => {
    const alert = makeAlert(payload)

    if (payload.autoDismissAfterMs && payload.autoDismissAfterMs > 0) {
      const timeoutId = window.setTimeout(() => {
        useAlertsStore.getState().dismissAlert(alert.id)
      }, payload.autoDismissAfterMs)
      autoDismissTimeouts.set(alert.id, timeoutId)
    }

    set((state) => ({
      ...state,
      alerts: [alert, ...state.alerts].slice(0, 5),
    }))
  },
  markAlertAsRead: (alertId) =>
    set((state) => ({
      ...state,
      alerts: state.alerts.map((alert) =>
        alert.id === alertId ? { ...alert, read: true } : alert,
      ),
    })),
  acknowledgeAlert: (alertId) =>
    set((state) => {
      const targetAlert = state.alerts.find((alert) => alert.id === alertId)
      if (!targetAlert) {
        return state
      }

      clearAutoDismissTimeout(alertId)

      return {
        ...state,
        alerts: state.alerts.filter((alert) => alert.id !== alertId),
        handledAlerts: [
          {
            ...targetAlert,
            read: true,
            acknowledged: true,
            handledAt: Date.now(),
          },
          ...state.handledAlerts,
        ].slice(0, 200),
      }
    }),
  dismissAlert: (alertId) => {
    clearAutoDismissTimeout(alertId)

    set((state) => ({
      ...state,
      alerts: state.alerts.filter((alert) => alert.id !== alertId),
    }))
  },
  markAllAlertsAsRead: () =>
    set((state) => ({
      ...state,
      alerts: state.alerts.map((alert) => ({ ...alert, read: true })),
    })),
}))

export default useAlertsStore