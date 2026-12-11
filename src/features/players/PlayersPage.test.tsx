import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, cleanup, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import PlayersPage from './PlayersPage'
import { EMPTY_FILTERS, type Player, type PlayerLoader } from './playerLoader'

afterEach(cleanup)

const player: Player = {
  id: 1,
  firstName: 'Mike',
  lastName: 'Trout',
  position: 'OF',
  age: 34,
  currentTeam: 'Los Angeles Angels',
  currentOrg: 'Los Angeles Angels',
  bats: 'R',
  throws: 'R',
  birthDate: '1991-08-07',
  birthCity: 'Vineland',
  birthStateProvince: 'NJ',
  birthCountry: 'USA',
  height: '6\' 2"',
  weight: 235,
  active: true,
  mlbDebutDate: '2011-07-08',
  status: 'Active',
  lastSeasonSeen: 2026,
  lastLevelSeen: 'MLB',
  headshotUrl: 'https://img.mlbstatic.com/example/545361',
}

type LoadPage = PlayerLoader['loadPage']

function renderPage(loadPage: LoadPage, orgs: string[] = ['Los Angeles Angels', 'Toledo Mud Hens']) {
  const loader: PlayerLoader = { loadPage, loadOrgs: async () => ({ ok: true, orgs }) }
  return render(
    <MemoryRouter initialEntries={['/leagues/l1/players']}>
      <PlayersPage leagueId="l1" loader={loader} />
    </MemoryRouter>,
  )
}

describe('PlayersPage', () => {
  it('renders the page title', () => {
    renderPage(() => new Promise(() => {}))
    expect(screen.getByRole('heading', { name: 'Players' })).toBeTruthy()
  })

  it('lists name, position, age and team', async () => {
    renderPage(async () => ({ ok: true, players: [player], total: 1 }))
    const row = (await screen.findByRole('button', { name: 'Mike Trout' })).closest('tr')!
    expect(within(row).getByText('OF')).toBeTruthy()
    expect(within(row).getByText('34')).toBeTruthy()
    expect(within(row).getByText('Los Angeles Angels')).toBeTruthy()
  })

  it('opens a modal with the remaining details when the name is clicked', async () => {
    renderPage(async () => ({ ok: true, players: [player], total: 1 }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mike Trout' }))
    const dialog = screen.getByRole('dialog', { name: 'Mike Trout' })
    expect(within(dialog).getByText('R / R')).toBeTruthy()
    expect(within(dialog).getByText('Vineland, NJ, USA')).toBeTruthy()
    expect(within(dialog).getByText('235 lbs')).toBeTruthy()
    expect(within(dialog).getByText('MT')).toBeTruthy()
    expect(dialog.querySelector('img')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows an error when loading fails', async () => {
    renderPage(async () => ({ ok: false, reason: 'Players could not be loaded.' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Players could not be loaded.')
  })

  it('requests the next page from the loader', async () => {
    const loadPage = vi.fn<LoadPage>(async () => ({ ok: true, players: [player], total: 60 }))
    renderPage(loadPage)
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }))
    await waitFor(() => expect(loadPage).toHaveBeenLastCalledWith(1, 25, EMPTY_FILTERS))
  })

  it('shows the total number of matching players', async () => {
    renderPage(async () => ({ ok: true, players: [player], total: 1234 }))
    expect(await screen.findByText('1,234 players')).toBeTruthy()
  })

  describe('filters', () => {
    it('searches by name after typing pauses and goes back to page 1', async () => {
      const loadPage = vi.fn<LoadPage>(async () => ({ ok: true, players: [player], total: 60 }))
      renderPage(loadPage)
      fireEvent.click(await screen.findByRole('button', { name: 'Next' }))
      await waitFor(() => expect(loadPage).toHaveBeenLastCalledWith(1, 25, EMPTY_FILTERS))
      fireEvent.change(screen.getByLabelText('Search by name'), { target: { value: '  Mike Trout ' } })
      await waitFor(() =>
        expect(loadPage).toHaveBeenLastCalledWith(0, 25, { ...EMPTY_FILTERS, name: 'Mike Trout' }),
      )
    })

    it('does not query on every keystroke', async () => {
      const loadPage = vi.fn<LoadPage>(async () => ({ ok: true, players: [player], total: 1 }))
      renderPage(loadPage)
      await screen.findByRole('button', { name: 'Mike Trout' })
      const input = screen.getByLabelText('Search by name')
      fireEvent.change(input, { target: { value: 'M' } })
      fireEvent.change(input, { target: { value: 'Mi' } })
      fireEvent.change(input, { target: { value: 'Mik' } })
      await waitFor(() => expect(loadPage).toHaveBeenLastCalledWith(0, 25, { ...EMPTY_FILTERS, name: 'Mik' }))
      const nameQueries = loadPage.mock.calls.filter(([, , f]) => f.name !== '')
      expect(nameQueries).toHaveLength(1)
    })

    it('filters by organization, level and position', async () => {
      const loadPage = vi.fn<LoadPage>(async () => ({ ok: true, players: [player], total: 1 }))
      renderPage(loadPage)
      await screen.findByRole('option', { name: 'Los Angeles Angels' })
      fireEvent.change(screen.getByLabelText('Organization'), { target: { value: 'Los Angeles Angels' } })
      fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'AAA' } })
      fireEvent.change(screen.getByLabelText('Position'), { target: { value: 'SS' } })
      await waitFor(() =>
        expect(loadPage).toHaveBeenLastCalledWith(0, 25, {
          name: '',
          org: 'Los Angeles Angels',
          level: 'AAA',
          position: 'SS',
        }),
      )
    })

    it('clears every filter', async () => {
      const loadPage = vi.fn<LoadPage>(async () => ({ ok: true, players: [player], total: 1 }))
      renderPage(loadPage)
      await screen.findByRole('button', { name: 'Mike Trout' })
      expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
      fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'MLB' } })
      fireEvent.change(screen.getByLabelText('Search by name'), { target: { value: 'trout' } })
      fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
      await waitFor(() => expect(loadPage).toHaveBeenLastCalledWith(0, 25, EMPTY_FILTERS))
      expect((screen.getByLabelText('Search by name') as HTMLInputElement).value).toBe('')
      expect((screen.getByLabelText('Level') as HTMLSelectElement).value).toBe('')
    })

    it('says so when no player matches', async () => {
      renderPage(async () => ({ ok: true, players: [], total: 0 }))
      fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'MLB' } })
      expect(await screen.findByText('No players match your filters.')).toBeTruthy()
    })
  })
})
