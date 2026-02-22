import { useEffect, useRef } from 'react'
import { BENGALURU_VEHICLES, clampPositionToCityBounds, BENGALURU_CITY_CONFIG } from '../app/cityConfig'
import { BENGALURU_OFFICE_CONFIG } from '../app/officeConfig'
import useAlertsStore from '../store/alertsStore'
import useFleetStore from '../store/fleetStore'
import usePlaybackStore from '../store/playbackStore'
import { getDistanceMeters, isInsideGeofence } from '../utils/geofence'
import { normalizeArrivedVehicle } from '../utils/vehicleNormalization'
import { findNearestRouteIndex } from '../utils/routeSnapping'
import { getHeadingDegrees } from '../utils/heading'
import useDashboardUiStore from '../store/dashboardUiStore'
import { PLANNED_ROUTES } from '../features/trips/mockPlannedRoutes'

const UPDATE_INTERVAL_MS = 2000
const MOVE_RATIO = 0.035
const PICKUP_NOTIFICATION_MS = 30000
const PICKUP_PULSE_MS = 2000
const DELAY_THRESHOLD_MINUTES = 5
const ETA_INCREASE_THRESHOLD_MINUTES = 3

const VEHICLE_SCENARIO_CONFIG = {
  'CAR-001': { scenario: 'normal', speed: 40, moveRatio: 0.050 },
  'CAR-002': { scenario: 'delayed', speed: 20, moveRatio: 0.027 },
  'CAR-003': { scenario: 'alert', speed: 35, moveRatio: 0.040 },
  'CAR-004': { scenario: 'delayed', speed: 22, moveRatio: 0.030 },
  'CAR-005': { scenario: 'alert', speed: 32, moveRatio: 0.038 },
}

const BASE_SPEED_KMPH_BY_VEHICLE_ID = {
  'CAR-001': 40,
  'CAR-002': 20,
  'CAR-003': 35,
  'CAR-004': 22,
  'CAR-005': 32,
}

const moveTowardOffice = (position, vehicleId) => {
  const [lat, lng] = position
  const [officeLat, officeLng] = BENGALURU_OFFICE_CONFIG.coordinates
  const config = VEHICLE_SCENARIO_CONFIG[vehicleId] ?? { moveRatio: MOVE_RATIO }
  const ratio = config.moveRatio

  return [lat + (officeLat - lat) * ratio, lng + (officeLng - lng) * ratio]
}

const getRemainingDistanceMetersToGeofence = (position) => {
  const distanceToOffice = getDistanceMeters(position, BENGALURU_OFFICE_CONFIG.coordinates)
  return Math.max(0, distanceToOffice - BENGALURU_OFFICE_CONFIG.geofenceRadiusMeters)
}

const getEtaMinutes = (remainingDistanceMeters, speedKmph) => {
  if (speedKmph <= 0 || remainingDistanceMeters <= 0) {
    return 0
  }

  const metersPerMinute = (speedKmph * 1000) / 60
  return Math.ceil(remainingDistanceMeters / metersPerMinute)
}

const calculateRouteTotalDistance = (routePoints) => {
  if (!routePoints || routePoints.length < 2) {
    return 0
  }

  let totalDistance = 0
  for (let i = 0; i < routePoints.length - 1; i++) {
    const distance = getDistanceMeters(routePoints[i], routePoints[i + 1])
    totalDistance += distance
  }

  return totalDistance
}

function useMockWebSocket() {
  const setVehicles = useFleetStore((state) => state.setVehicles)
  const updateVehicles = useFleetStore((state) => state.updateVehicles)
  const setIsConnecting = useFleetStore((state) => state.setIsConnecting)
  const connectionAttempt = useFleetStore((state) => state.connectionAttempt)
  const setPickupNotification = useFleetStore((state) => state.setPickupNotification)
  const clearPickupNotification = useFleetStore((state) => state.clearPickupNotification)
  const setPickupPulseVehicleId = useFleetStore((state) => state.setPickupPulseVehicleId)
  const clearedExceptions = useFleetStore((state) => state.clearedExceptions)
  const acknowledgeClearedException = useFleetStore((state) => state.acknowledgeClearedException)
  const addAlert = useAlertsStore((state) => state.addAlert)
  const isPlaybackActive = usePlaybackStore((state) => state.isPlaybackActive)
  const selectedVehicleId = useDashboardUiStore((state) => state.selectedVehicleId)

  const isPlaybackActiveRef = useRef(isPlaybackActive)
  const hasConnectedRef = useRef(false)
  const selectedVehicleIdRef = useRef(selectedVehicleId)
  const previousSelectedIdRef = useRef(selectedVehicleId)
  const pickupTriggeredRef = useRef(new Map())
  const pickupNotificationTimeoutRef = useRef(null)
  const pickupPulseTimeoutRef = useRef(null)
  const previousEtaRef = useRef(new Map())
  const exceptionsRaisedRef = useRef(new Set())
  const vehicleTickCountRef = useRef(new Map())
  const scenarioAlertsTriggeredRef = useRef(new Set())
  const acknowledgedVehiclesRef = useRef(new Set())
  const vehicleStartTimeRef = useRef(new Map())
  const arrivedTimeoutRef = useRef(new Map())
  const vehicleDistanceRef = useRef(new Map())
  const routeTotalDistanceRef = useRef(new Map())
  const pickupArrivalTriggeredRef = useRef(new Set())

  useEffect(() => {
    isPlaybackActiveRef.current = isPlaybackActive
  }, [isPlaybackActive])

  useEffect(() => {
    selectedVehicleIdRef.current = selectedVehicleId
  }, [selectedVehicleId])

  useEffect(() => {
    const previousSelectedId = previousSelectedIdRef.current

    if (previousSelectedId === selectedVehicleId) {
      return
    }

    updateVehicles((previousVehicles) =>
      previousVehicles.map((vehicle) => {
        if (previousSelectedId && vehicle.id === previousSelectedId && vehicle.status !== 'arrived') {
          return {
            ...vehicle,
            isFollowingRoute: false,
          }
        }

        if (!selectedVehicleId || vehicle.id !== selectedVehicleId) {
          return vehicle
        }

        const routeData = PLANNED_ROUTES[selectedVehicleId]
        const routePoints = routeData?.route ?? []
        if (routePoints.length === 0) {
          return vehicle
        }

        const nearestRouteIndex = findNearestRouteIndex(vehicle.position, routePoints)
        const nextPosition = routePoints[nearestRouteIndex]
        const shouldUpdateHeading =
          nextPosition[0] !== vehicle.position[0] || nextPosition[1] !== vehicle.position[1]

        return {
          ...vehicle,
          isFollowingRoute: true,
          routeIndex: nearestRouteIndex,
          position: nextPosition,
          heading: shouldUpdateHeading
            ? getHeadingDegrees(vehicle.position, nextPosition)
            : vehicle.heading ?? 0,
        }
      }),
    )

    previousSelectedIdRef.current = selectedVehicleId
  }, [selectedVehicleId, updateVehicles])

  useEffect(() => {
    hasConnectedRef.current = false
    setIsConnecting(true)

    const seededVehicles = BENGALURU_VEHICLES.map((vehicle) => ({
      id: vehicle.id,
      vehicleId: vehicle.vehicleId,
      label: vehicle.label,
      vehicleNumber: vehicle.vehicleNumber,
      driverName: vehicle.driverName,
      phone: vehicle.phone,
      initialLatLng: vehicle.initialLatLng,
      speedKmph: 0,
      etaMinutes: 0,
      position: vehicle.initialLatLng,
      status: 'idle',
      scenario: vehicle.scenario,
      isFollowingRoute: false,
      routeIndex: 0,
      heading: 0,
      distanceTravelledMeters: 0,
    }))

    setVehicles(seededVehicles)

    const intervalId = window.setInterval(() => {
      console.log('[MockWebSocket] tick', new Date().toISOString())

      if (!hasConnectedRef.current) {
        setIsConnecting(false)
        hasConnectedRef.current = true
      }

      if (isPlaybackActiveRef.current) {
        return
      }

      updateVehicles((previousVehicles) =>
        previousVehicles.map((vehicle) => {
          if (vehicle.status === 'idle') {
            return vehicle
          }
          if (clearedExceptions.has(vehicle.id)) {
            acknowledgeClearedException(vehicle.id)
            exceptionsRaisedRef.current.delete(`${vehicle.id}-exception`)
            previousEtaRef.current.delete(vehicle.id)
            acknowledgedVehiclesRef.current.add(vehicle.id)
            
            if (vehicle.status === 'alert') {
              return {
                ...vehicle,
                status: 'in_progress',
              }
            }
          }

          if (vehicle.status === 'arrived') {
            const arrivedTime = arrivedTimeoutRef.current.get(vehicle.id)
            if (!arrivedTime) {
              arrivedTimeoutRef.current.set(vehicle.id, Date.now())
              return vehicle
            }
            
            const elapsedMs = Date.now() - arrivedTime
            if (elapsedMs > 3500) {
              arrivedTimeoutRef.current.delete(vehicle.id)
              scenarioAlertsTriggeredRef.current.delete(`${vehicle.id}-enroute`)
              scenarioAlertsTriggeredRef.current.delete(`${vehicle.id}-delayed`)
              scenarioAlertsTriggeredRef.current.delete(`${vehicle.id}-alert`)
              vehicleTickCountRef.current.delete(vehicle.id)
              vehicleStartTimeRef.current.delete(vehicle.id)
              vehicleDistanceRef.current.delete(vehicle.id)
              routeTotalDistanceRef.current.delete(vehicle.id)
              const vehicleRouteData = PLANNED_ROUTES[vehicle.id]
              const vehiclePickups = vehicleRouteData?.pickups ?? []
              vehiclePickups.forEach((_, pickupIndex) => {
                pickupArrivalTriggeredRef.current.delete(`${vehicle.id}-pickup-${pickupIndex}`)
              })
              
              return {
                ...vehicle,
                status: 'idle',
                speedKmph: 0,
                etaMinutes: 0,
                distanceTravelledMeters: 0,
              }
            }
            
            return vehicle
          }

          const normalizedStatus = vehicle.status
          let cruisingSpeed = BASE_SPEED_KMPH_BY_VEHICLE_ID[vehicle.id] ?? 20

          if (!vehicleStartTimeRef.current.has(vehicle.id) && vehicle.status === 'in_progress') {
            vehicleStartTimeRef.current.set(vehicle.id, Date.now())
          }

          const currentTickCount = (vehicleTickCountRef.current.get(vehicle.id) ?? 0) + 1
          vehicleTickCountRef.current.set(vehicle.id, currentTickCount)

          const vehicleScenarioPreCheck = vehicle.scenario ?? 'normal'
          const hasBeenAcknowledged = acknowledgedVehiclesRef.current.has(vehicle.id)
          if (vehicleScenarioPreCheck === 'alert' && !hasBeenAcknowledged && currentTickCount >= 6 && currentTickCount <= 9) {
            cruisingSpeed = cruisingSpeed * 0.2
          }

          let nextPosition = vehicle.position
          let nextStatus = normalizedStatus
          let enteredGeofence = false
          let routeIndex = vehicle.routeIndex ?? 0
          let isFollowingRoute = vehicle.isFollowingRoute

          if (vehicle.isFollowingRoute) {
            const routeData = PLANNED_ROUTES[vehicle.id]
            const routePoints = routeData?.route ?? []
            if (routePoints.length > 0) {
              const clampedIndex = Math.min(
                Math.max(routeIndex, 0),
                routePoints.length - 1,
              )
              const nextIndex = Math.min(clampedIndex + 1, routePoints.length - 1)

              nextPosition = routePoints[nextIndex]
              routeIndex = nextIndex

              const reachedEnd = nextIndex >= routePoints.length - 1
              const reachedOffice = isInsideGeofence(
                nextPosition,
                BENGALURU_OFFICE_CONFIG.coordinates,
                BENGALURU_OFFICE_CONFIG.geofenceRadiusMeters,
              )

              enteredGeofence = reachedEnd && reachedOffice
              isFollowingRoute = !reachedEnd
              nextStatus = enteredGeofence ? 'arrived' : normalizedStatus
            } else {
              isFollowingRoute = false
            }
          }

          if (!vehicle.isFollowingRoute || !isFollowingRoute) {
            const moved = moveTowardOffice(vehicle.position, vehicle.vehicleId)
            const clampedPosition = clampPositionToCityBounds(moved, BENGALURU_CITY_CONFIG)

            const reachedGeofence = isInsideGeofence(
              clampedPosition,
              BENGALURU_OFFICE_CONFIG.coordinates,
              BENGALURU_OFFICE_CONFIG.geofenceRadiusMeters,
            )

            nextPosition = clampedPosition
            enteredGeofence = reachedGeofence
            nextStatus = enteredGeofence ? 'arrived' : normalizedStatus
          }

          const finalPosition = enteredGeofence
            ? BENGALURU_OFFICE_CONFIG.coordinates
            : nextPosition

          const shouldUpdateHeading =
            finalPosition[0] !== vehicle.position[0] || finalPosition[1] !== vehicle.position[1]
          const nextHeading = shouldUpdateHeading
            ? getHeadingDegrees(vehicle.position, finalPosition)
            : vehicle.heading ?? 0

          const distanceThisTick = getDistanceMeters(vehicle.position, finalPosition)
          const totalDistance = (vehicleDistanceRef.current.get(vehicle.id) ?? 0) + distanceThisTick
          vehicleDistanceRef.current.set(vehicle.id, totalDistance)

          const nextSpeed = enteredGeofence ? 0 : cruisingSpeed
          const nextEta = getEtaMinutes(getRemainingDistanceMetersToGeofence(finalPosition), nextSpeed)

          const justArrived = enteredGeofence && vehicle.status !== 'arrived'
          if (justArrived) {
            addAlert({
              type: 'info',
              vehicleId: vehicle.id,
              driverName: vehicle.driverName,
              message: `${vehicle.driverName} arrived at office`,
              autoDismissAfterMs: 30000,
            })
          }
          const vehicleScenario = vehicle.scenario ?? 'normal'
          const previousEta = previousEtaRef.current.get(vehicle.id) ?? nextEta
          const exceptionKey = `${vehicle.id}-exception`
          const alreadyRaised = exceptionsRaisedRef.current.has(exceptionKey)
          const startTime = vehicleStartTimeRef.current.get(vehicle.id) ?? Date.now()
          const timeInProgressMs = Date.now() - startTime
          
          const routeData = PLANNED_ROUTES[vehicle.id]
          const routePoints = routeData?.route ?? []
          let routeTotalDistance = routeTotalDistanceRef.current.get(vehicle.id)
          if (!routeTotalDistance && routePoints.length > 0) {
            routeTotalDistance = calculateRouteTotalDistance(routePoints)
            routeTotalDistanceRef.current.set(vehicle.id, routeTotalDistance)
          }
          
          const routeProgress = routeTotalDistance > 0 ? (totalDistance / routeTotalDistance) : 0
          const hasReachedRouteThreshold = routeProgress >= 0.30
          const hasBeenMovingLong = timeInProgressMs > 15000
          const canTriggerDelay = hasReachedRouteThreshold || hasBeenMovingLong

          if (vehicleScenario === 'normal' && nextStatus !== 'arrived') {
            const enRouteKey = `${vehicle.id}-enroute`
            if (!scenarioAlertsTriggeredRef.current.has(enRouteKey)) {
              scenarioAlertsTriggeredRef.current.add(enRouteKey)
              addAlert({
                type: 'info',
                vehicleId: vehicle.id,
                driverName: vehicle.driverName,
                message: `${vehicle.driverName} is en route to office`,
                autoDismissAfterMs: 30000,
              })
            }
          }

          if (vehicleScenario === 'delayed' && nextStatus !== 'arrived' && nextStatus !== 'alert') {
            const isDelayed = nextEta > DELAY_THRESHOLD_MINUTES && canTriggerDelay
            if (isDelayed) {
              nextStatus = 'delayed'
              
              const delayedKey = `${vehicle.id}-delayed`
              if (!scenarioAlertsTriggeredRef.current.has(delayedKey)) {
                scenarioAlertsTriggeredRef.current.add(delayedKey)
                addAlert({
                  type: 'info',
                  vehicleId: vehicle.id,
                  driverName: vehicle.driverName,
                  message: `${vehicle.driverName} is delayed`,
                  autoDismissAfterMs: 30000,
                })
              }
            }
          } else if (vehicleScenario === 'alert' && nextStatus !== 'arrived') {
            const isDelayed = nextEta > DELAY_THRESHOLD_MINUTES && canTriggerDelay
            if (isDelayed && nextStatus !== 'alert') {
              nextStatus = 'delayed'
            }

            const etaIncreased = nextEta > previousEta + ETA_INCREASE_THRESHOLD_MINUTES
            if (etaIncreased && !alreadyRaised && nextStatus !== 'arrived' && canTriggerDelay) {
              nextStatus = 'alert'
              exceptionsRaisedRef.current.add(exceptionKey)
              addAlert({
                type: 'operator_attention',
                vehicleId: vehicle.id,
                driverName: vehicle.driverName,
                message: `${vehicle.driverName} requires operator attention`,
              })
            }
          }

          previousEtaRef.current.set(vehicle.id, nextEta)

          const vehicleRouteData = PLANNED_ROUTES[vehicle.id]
          const vehiclePickups = vehicleRouteData?.pickups ?? []
          vehiclePickups.forEach((pickup, pickupIndex) => {
            const pickupAlertKey = `${vehicle.id}-pickup-${pickupIndex}`
            if (pickupArrivalTriggeredRef.current.has(pickupAlertKey)) {
              return
            }

            const isAtPickup = isInsideGeofence(
              finalPosition,
              pickup.position,
              pickup.radiusMeters,
            )

            if (isAtPickup) {
              pickupArrivalTriggeredRef.current.add(pickupAlertKey)
              addAlert({
                type: 'info',
                vehicleId: vehicle.id,
                driverName: vehicle.driverName,
                message: `${vehicle.driverName} arrived at ${pickup.name}`,
                autoDismissAfterMs: 25000,
              })
            }
          })

          const selectedId = selectedVehicleIdRef.current
          const selectedRoute = selectedId ? PLANNED_ROUTES[selectedId] : null
          if (selectedId && selectedRoute && selectedId === vehicle.id) {
            const pickups = selectedRoute.pickups ?? []
            const triggered = pickupTriggeredRef.current.get(vehicle.id) ?? new Set()

            pickups.forEach((pickup, index) => {
              if (triggered.has(index)) {
                return
              }

              const isAtPickup = isInsideGeofence(
                finalPosition,
                pickup.position,
                pickup.radiusMeters,
              )

              if (isAtPickup) {
                triggered.add(index)
                pickupTriggeredRef.current.set(vehicle.id, triggered)
                setPickupNotification({
                  message: `Cab arrived for ${pickup.name}`,
                  employeeName: pickup.name,
                  vehicleId: vehicle.id,
                })
                setPickupPulseVehicleId(vehicle.id)

                if (pickupPulseTimeoutRef.current) {
                  clearTimeout(pickupPulseTimeoutRef.current)
                }

                pickupPulseTimeoutRef.current = window.setTimeout(() => {
                  setPickupPulseVehicleId(null)
                }, PICKUP_PULSE_MS)

                if (pickupNotificationTimeoutRef.current) {
                  clearTimeout(pickupNotificationTimeoutRef.current)
                }

                pickupNotificationTimeoutRef.current = window.setTimeout(() => {
                  clearPickupNotification()
                }, PICKUP_NOTIFICATION_MS)
              }
            })
          }

          return {
            ...vehicle,
            speedKmph: enteredGeofence ? 0 : Math.round(nextSpeed),
            etaMinutes: nextEta,
            position: finalPosition,
            status: nextStatus,
            isFollowingRoute,
            routeIndex,
            baseSpeedKmph: cruisingSpeed,
            scenario: vehicle.scenario,
            distanceTravelledMeters: totalDistance,
            heading: nextHeading,
          }
        }),
      )
    }, UPDATE_INTERVAL_MS)

    return () => {
      window.clearInterval(intervalId)

      if (pickupNotificationTimeoutRef.current) {
        clearTimeout(pickupNotificationTimeoutRef.current)
      }

      if (pickupPulseTimeoutRef.current) {
        clearTimeout(pickupPulseTimeoutRef.current)
      }

    }
  }, [
    addAlert,
    acknowledgeClearedException,
    connectionAttempt,
    clearPickupNotification,
    setIsConnecting,
    setPickupNotification,
    setPickupPulseVehicleId,
    setVehicles,
    updateVehicles,
  ])
}

export default useMockWebSocket