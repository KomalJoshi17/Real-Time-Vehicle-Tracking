import { fireEvent, render, screen } from '@testing-library/react'
import RealTimeAlertFeed from '../components/layout/RealTimeAlertFeed'
import useAlertsStore from '../store/alertsStore'
import useFleetStore from '../store/fleetStore'

describe('RealTimeAlertFeed', () => {
  beforeEach(() => {
    useAlertsStore.setState({ alerts: [] })
    useFleetStore.setState({ vehicles: [] })
  })

  it('renders unread badge count', () => {
    useAlertsStore.setState({
      alerts: [
        {
          id: 'ALERT-1',
          type: 'geofence',
          message: 'Test alert',
          vehicleId: 'VH-001',
          timestamp: Date.now(),
          read: false,
          acknowledged: false,
        },
      ],
    })

    render(<RealTimeAlertFeed />)

    expect(screen.getByText(/1 unread/i)).toBeInTheDocument()
  })

  it('removes an exception alert and resets status when acknowledged', () => {
    useFleetStore.setState({
      vehicles: [
        {
          id: 'VH-001',
          label: 'Test Vehicle',
          vehicleNumber: 'KA-01-TEST',
          driverName: 'Test Driver',
          status: 'alert',
          position: [12.97, 77.59],
          etaMinutes: 5,
          speedKmph: 20,
        },
      ],
    })

    useAlertsStore.setState({
      alerts: [
        {
          id: 'ALERT-1',
          type: 'operator_attention',
          message: 'Test alert',
          vehicleId: 'VH-001',
          timestamp: Date.now(),
          read: false,
          acknowledged: false,
        },
      ],
      handledAlerts: [],
    })

    render(<RealTimeAlertFeed />)

    fireEvent.click(screen.getByRole('button', { name: /acknowledge alert ALERT-1/i }))

    expect(screen.queryByText('Test alert')).not.toBeInTheDocument()
    expect(useAlertsStore.getState().alerts).toHaveLength(0)
    expect(useAlertsStore.getState().handledAlerts).toHaveLength(1)
    expect(useAlertsStore.getState().handledAlerts[0].acknowledged).toBe(true)

    const updatedVehicle = useFleetStore.getState().vehicles[0]
    expect(updatedVehicle.status).toBe('in_progress')
  })

  it('does not render call driver action', () => {
    useAlertsStore.setState({
      alerts: [
        {
          id: 'ALERT-2',
          type: 'delay',
          message: 'Another alert',
          vehicleId: 'VH-001',
          timestamp: Date.now(),
          read: false,
          acknowledged: false,
        },
      ],
    })

    render(<RealTimeAlertFeed />)

    expect(screen.queryByRole('button', { name: /call driver/i })).not.toBeInTheDocument()
  })

  it('does not show acknowledge button for info alerts', () => {
    useAlertsStore.setState({
      alerts: [
        {
          id: 'ALERT-3',
          type: 'info',
          message: 'Ravi Kumar arrived at office',
          vehicleId: 'VH-001',
          driverName: 'Ravi Kumar',
          timestamp: Date.now(),
          read: false,
          acknowledged: false,
        },
      ],
    })

    render(<RealTimeAlertFeed />)

    expect(screen.queryByRole('button', { name: /acknowledge/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument()
  })
})