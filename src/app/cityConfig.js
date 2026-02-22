export const BENGALURU_CITY_CONFIG = {
  name: 'Bengaluru',
  center: [12.9716, 77.5946],
  defaultZoom: 12,
  focusZoom: 14,
  bounds: {
    southWest: [12.734, 77.379],
    northEast: [13.173, 77.836],
  },
  zoomLimits: {
    min: 11,
    max: 17,
  },
}
export const BENGALURU_VEHICLES = [
  {
    id: 'CAR-001',
    vehicleId: 'CAR-001',
    label: 'Car 1',
    vehicleNumber: 'KA-01-AB-0001',
    driverName: 'Arun Kumar',
    phone: '+91 98765 10001',
    initialLatLng: [12.920, 77.560],
    position: [12.920, 77.560],
    status: 'idle',
    scenario: 'normal',
    distanceTravelledMeters: 0,
  },
  {
    id: 'CAR-002',
    vehicleId: 'CAR-002',
    label: 'Car 2',
    vehicleNumber: 'KA-02-CD-0002',
    driverName: 'Bhavna Singh',
    phone: '+91 98765 20002',
    initialLatLng: [13.010, 77.680],
    position: [13.010, 77.680],
    status: 'idle',
    scenario: 'delayed',
    distanceTravelledMeters: 0,
  },
  {
    id: 'CAR-003',
    vehicleId: 'CAR-003',
    label: 'Car 3',
    vehicleNumber: 'KA-03-EF-0003',
    driverName: 'Chintan Patel',
    phone: '+91 98765 30003',
    initialLatLng: [12.895, 77.710],
    position: [12.895, 77.710],
    status: 'idle',
    scenario: 'alert',
    distanceTravelledMeters: 0,
  },
  {
    id: 'CAR-004',
    vehicleId: 'CAR-004',
    label: 'Car 4',
    vehicleNumber: 'KA-04-GH-0004',
    driverName: 'Deepak Reddy',
    phone: '+91 98765 40004',
    initialLatLng: [12.975, 77.735],
    position: [12.975, 77.735],
    status: 'idle',
    scenario: 'delayed',
    distanceTravelledMeters: 0,
  },
  {
    id: 'CAR-005',
    vehicleId: 'CAR-005',
    label: 'Car 5',
    vehicleNumber: 'KA-05-IJ-0005',
    driverName: 'Esha Sharma',
    phone: '+91 98765 50005',
    initialLatLng: [12.940, 77.620],
    position: [12.940, 77.620],
    status: 'idle',
    scenario: 'alert',
    distanceTravelledMeters: 0,
  },
]

export const getCityBounds = (cityConfig) => [
  cityConfig.bounds.southWest,
  cityConfig.bounds.northEast,
]

export const clampPositionToCityBounds = (position, cityConfig) => {
  const [lat, lng] = position
  const [minLat, minLng] = cityConfig.bounds.southWest
  const [maxLat, maxLng] = cityConfig.bounds.northEast

  const clampedLat = Math.min(Math.max(lat, minLat), maxLat)
  const clampedLng = Math.min(Math.max(lng, minLng), maxLng)

  return [clampedLat, clampedLng]
}