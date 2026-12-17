import { useCallback, useEffect, useRef, useState } from 'react';
import { signOut, type SessionUser } from './session.ts';
import { RegistrationForm } from '../registration/RegistrationForm.tsx';
import { StudentTrainerPanel } from '../trainers/StudentTrainerPanel.tsx';
import { TrainerStudentsPanel } from '../trainers/TrainerStudentsPanel.tsx';
import { StudentPlanningPanel } from '../plans/StudentPlanningPanel.tsx';
import { ProgramHistoryPanel } from '../plans/ProgramHistoryPanel.tsx';
import { getStudentHistory, getStudentHistoryDetail } from '../plans/student-planning.ts';
import { parseStudentRoute, studentHref, type StudentRoute } from '../plans/student-navigation.ts';
import { isTrainerForm, parseTrainerRoute, trainerHref, type NavigateTrainer } from '../trainers/trainer-navigation.ts';
import { Icon } from '../ui/Icon.tsx';
import { AppearanceSettings } from '../ui/AppearanceSettings.tsx';
import { ExerciseCatalogPanel } from '../catalog/ExerciseCatalogPanel.tsx';
import { TrainerAccountsPanel } from '../trainers/TrainerAccountsPanel.tsx';
import { WorkoutPanel } from '../workouts/WorkoutPanel.tsx';
import { WorkoutHistoryPanel } from '../workouts/WorkoutHistoryPanel.tsx';
import { getWorkoutHistory, getWorkoutsToday } from '../workouts/workouts.ts';
import { ReportsPanel } from '../admin/ReportsPanel.tsx';
import { parseAdminView, trainerIdOf, type AdminView } from '../admin/admin-navigation.ts';
import { TrainerDetailPanel } from '../admin/TrainerDetailPanel.tsx';
import { TrainerAlertsPanel } from '../trainers/TrainerAlertsPanel.tsx';
import { ProgressPanel } from '../workouts/ProgressPanel.tsx';
import { getWorkoutProgress } from '../workouts/progress.ts';
import type { Theme } from '../ui/theme.ts';

/** Callback fijo: el panel del entrenador vuelve a consultar si cambia. */
const ignoreCanChoose = () => undefined;

export function SessionScreen({ user, backendStatus, theme, preferenceSaved, onThemeChange, onSignedOut }: {
  user: SessionUser;
  backendStatus: 'checking' | 'connected' | 'unavailable';
  onSignedOut: () => void;
  theme: Theme;
  preferenceSaved: boolean;
  onThemeChange: (theme: Theme) => void;
}) {
  const [route, setRoute] = useState(() => parseTrainerRoute(location.hash));
  const [studentRoute, setStudentRoute] = useState(() => parseStudentRoute(location.hash));
  const routeRef = useRef(route);
  routeRef.current = route;
  const routeStateRef = useRef<unknown>(history.state);
  // Durante un guardado se bloquea la navegación para no perder el formulario.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const onBusyChange = useCallback((value: boolean) => {
    busyRef.current = value;
    setBusy(value);
  }, []);
  const [closing, setClosing] = useState(false),
    [message, setMessage] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const account = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<AdminView>(() => parseAdminView(location.hash));
  const viewRef = useRef(view);
  viewRef.current = view;
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const navigate: NavigateTrainer = useCallback((next, exercise) => {
    if (busyRef.current) {
      return;
    }

    const hash = trainerHref(next);

    if (location.hash !== hash) {
      location.hash = hash;
    }

    routeStateRef.current = exercise ? { exercise } : null;
    history.replaceState(routeStateRef.current, '', hash);
    setRoute(next);
  }, []);
  const navigateStudent = useCallback((next: StudentRoute) => {
    const hash = studentHref(next);

    if (location.hash !== hash) {
      location.hash = hash;
    }

    history.replaceState(null, '', hash);
    setStudentRoute(next);
  }, []);
  const changeStudentView = useCallback((showList: boolean) => navigateStudent({ screen: showList ? 'trainers' : 'home' }), [navigateStudent]);
  useEffect(() => {
    if (user.role === 'trainer' && !location.hash) {
      history.replaceState(null, '', '#students');
    }

    const changed = () => {
      if (user.role === 'student') {
        setStudentRoute(parseStudentRoute(location.hash));

        return;
      }

      if (busyRef.current) {
        // El administrador guarda su pantalla en la dirección; el resto, la ruta del entrenador.
        const admin = user.role === 'admin' && routeRef.current.screen !== 'settings';
        history.replaceState(routeStateRef.current, '', admin ? '#' + viewRef.current : trainerHref(routeRef.current));

        return;
      }

      routeStateRef.current = history.state;
      setRoute(parseTrainerRoute(location.hash));
      if (user.role === 'admin') setView(parseAdminView(location.hash));
    };
    window.addEventListener('hashchange', changed);

    return () => window.removeEventListener('hashchange', changed);
  }, [user.role]);
  const student = user.role === 'student';
  const studentRoutineId = studentRoute.screen === 'routine' ? studentRoute.routineId : undefined;
  const studentHistoryId = studentRoute.screen === 'history' ? studentRoute.programId : undefined;
  const studentWorkoutId = studentRoute.screen === 'workout' ? studentRoute.workoutId : undefined;
  const studentPastWorkoutId = studentRoute.screen === 'workouts' ? studentRoute.workoutId : undefined;
  const studentProgressId = studentRoute.screen === 'progress' ? studentRoute.exerciseId : undefined;
  // Entrenamiento en curso del alumno, para retomarlo desde la navegación. Se consulta al cambiar de pantalla.
  const [activeWorkoutId, setActiveWorkoutId] = useState<number | null>(null);
  useEffect(() => {
    if (!student) {
      return;
    }

    const controller = new AbortController();
    getWorkoutsToday(controller.signal)
      .then(value => { if (!controller.signal.aborted) setActiveWorkoutId(value.inProgress?.id ?? null); })
      // Sin la consulta solo falta el acceso directo: la pantalla de inicio sigue ofreciendo retomarlo.
      .catch(() => undefined);

    return () => controller.abort();
  }, [student, studentRoute]);
  const pageScreen = student ? studentRoute.screen : route.screen === 'catalog' || route.screen === 'exercise' ? 'routine' : route.screen;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!student && (routeRef.current.screen === 'catalog' || routeRef.current.screen === 'exercise')) {
        return;
      }

      document.getElementById('page-title')?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });

    return () => cancelAnimationFrame(frame);
  }, [pageScreen, route.studentId, route.programId, route.routineId, route.workoutId, route.exerciseId, studentRoutineId, studentHistoryId, studentWorkoutId, studentPastWorkoutId, studentProgressId, student, view]);
  useEffect(() => {
    if (!accountOpen) {
      return;
    }

    const outside = (event: PointerEvent) => {
      if (!account.current?.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountOpen(false);
        account.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);

    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [accountOpen]);

  async function close() {
    if (request.current || busyRef.current) {
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setClosing(true);
    setMessage('');

    try {
      await signOut(controller.signal);

      if (!controller.signal.aborted) {
        history.replaceState(null, '', location.pathname);
        onSignedOut();
      }
    }
    catch (error: unknown) {
      if (!controller.signal.aborted) {
        setMessage(error instanceof Error ? error.message : 'No se pudo cerrar sesión.');
      }
    }
    finally {
      request.current = null;

      if (!controller.signal.aborted) {
        setClosing(false);
      }
    }
  }

  const trainer = user.role === 'trainer';
  const settings = student ? studentRoute.screen === 'settings' : route.screen === 'settings';
  // Los formularios del entrenador tienen «Cancelar» y ocultan la barra móvil; «Crear entrenador» no, así que la conserva.
  const form = !settings && trainer && isTrainerForm(route);
  const home = !settings && (student ? studentRoute.screen === 'home' : trainer ? route.screen === 'home' : view === 'home');
  const destinationLabel = user.role === 'admin' ? 'Crear entrenador' : trainer ? 'Alumnos' : 'Entrenadores';
  const goHome = () => {
    if (student) {
      navigateStudent({ screen: 'home' });
    } else {
      if (trainer) {
        navigate({ screen: 'home' });
      } else {
        goView('home');
      }
    }
  };
  const goDestination = () => {
    if (student) {
      navigateStudent({ screen: 'trainers' });
    } else if (trainer) {
      navigate({ screen: 'students' });
    } else {
      goView('create-trainer');
    }
  };
  /** Pantalla del administrador: queda en la dirección y sale de Configuración si estaba ahí. */
  function goView(next: AdminView) {
    if (busyRef.current) {
      return;
    }

    const hash = next === 'home' ? '#home' : '#' + next;

    if (location.hash !== hash) {
      location.hash = hash;
    }

    setRoute(parseTrainerRoute(hash));
    setView(next);
  }
  const goTrainers = () => goView('trainers');
  // Cada pestaña de Reportes tiene su dirección.
  const reportViews = { attendance: 'attendance', students: 'student-activity', equipment: 'equipment-usage' } as const;
  const reportTab = (Object.keys(reportViews) as (keyof typeof reportViews)[]).find(tab => reportViews[tab] === view) ?? null;
  const goAttendance = () => goView('attendance');
  const goCatalog = () => goView('catalog');
  const goSettings = () => {
    setAccountOpen(false);

    if (student) {
      navigateStudent({ screen: 'settings' });
    } else {
      navigate({ screen: 'settings' });
    }
  };
  // Progreso del alumno: evolución por ejercicio y entrenamientos realizados, en la misma sección.
  const progressTabs = <nav className="tabs" aria-label="Progreso">
    <button type="button" aria-current={studentRoute.screen === 'progress' ? 'page' : undefined} onClick={() => navigateStudent({ screen: 'progress' })}>Ejercicios</button>
    <button type="button" aria-current={studentRoute.screen === 'workouts' ? 'page' : undefined} onClick={() => navigateStudent({ screen: 'workouts' })}>Entrenamientos</button>
  </nav>;
  const navigation = <>
    <button
      type="button"
      className="nav-item"
      disabled={busy}
      aria-current={home ? 'page' : student && studentRoute.screen === 'routine' ? 'true' : undefined}
      onClick={goHome}
    ><Icon name="home" />Inicio</button>
    {student &&
      <button
        type="button"
        className="nav-item nav-resume"
        disabled={busy}
        aria-current={activeWorkoutId !== null && studentWorkoutId === activeWorkoutId ? 'page' : undefined}
        // Sin entrenamiento en curso lleva a «Mi plan», donde se elige la rutina del día.
        onClick={() => navigateStudent(activeWorkoutId === null ? { screen: 'home' } : { screen: 'workout', workoutId: activeWorkoutId })}
      ><Icon name="dumbbell" /><span className="nav-label">{activeWorkoutId === null ? 'Elegir entrenamiento' : 'Retomar entrenamiento'}</span></button>}
    {student &&
      <button
        type="button"
        className="nav-item"
        disabled={busy}
        aria-current={['progress', 'workouts', 'history'].includes(studentRoute.screen) ? 'page' : undefined}
        onClick={() => navigateStudent({ screen: 'progress' })}
      ><Icon name="chart" />Progreso</button>}
    {!student &&
      <button
        type="button"
        className="nav-item"
        disabled={busy}
        aria-current={!home && !settings && (trainer ? route.screen !== 'exercises' : view !== 'catalog' && view !== 'trainers' && view !== 'attendance') ? 'page' : undefined}
        onClick={goDestination}
      >
        <Icon name="users" />
        {destinationLabel}
      </button>}
    {trainer &&
      <button
        type="button"
        className="nav-item"
        disabled={busy}
        aria-current={!settings && route.screen === 'exercises' ? 'page' : undefined}
        onClick={() => navigate({ screen: 'exercises' })}
      >
        <Icon name="dumbbell" />
        Catálogo
      </button>}
    {user.role === 'admin' &&
      <button
        type="button"
        className="nav-item"
        disabled={busy}
        aria-current={!settings && (view === 'trainers' || trainerIdOf(view) !== null) ? 'page' : undefined}
        onClick={goTrainers}
      >
        <Icon name="users" />
        Entrenadores
      </button>}
    {user.role === 'admin' &&
      <button
        type="button"
        className="nav-item"
        disabled={busy}
        aria-current={!settings && view === 'catalog' ? 'page' : undefined}
        onClick={goCatalog}
      >
        <Icon name="edit" />
        Catálogo
      </button>}
    {user.role === 'admin' &&
      <button
        type="button"
        className="nav-item"
        disabled={busy}
        aria-current={!settings && reportTab !== null ? 'page' : undefined}
        onClick={goAttendance}
      >
        <Icon name="chart" />
        Reportes
      </button>}
  </>;

  return <div className="app-shell">
    <header className="app-top">
      <button
        type="button"
        className="wordmark"
        onClick={goHome}
        disabled={busy}
        aria-label="GymHelper, inicio"
      >Gym<span>Helper</span></button>
      <div className="header-actions">
        <div className="account-wrap" ref={account}>
          <button
            type="button"
            className="account"
            aria-expanded={accountOpen}
            aria-controls="account-menu"
            onClick={() => setAccountOpen(value => !value)}
          >
            <span className="avatar" aria-hidden="true">
              {user.firstName.slice(0, 1)}
              {user.lastName.slice(0, 1)}
            </span>
            <span className="account-name">{user.firstName}</span>
            <Icon name="down" />
          </button>
          {accountOpen &&
            <div id="account-menu" className="account-menu">
              <p className="small muted">{user.firstName} {user.lastName}</p>
              {student &&
                <button type="button" onClick={goSettings} disabled={busy}><Icon name="users" />Perfil</button>}
              <button type="button" onClick={close} disabled={closing || busy}>
                <Icon name="exit" />
                {closing ? 'Cerrando sesión…' : 'Cerrar sesión'}
              </button>
              {backendStatus !== 'connected' &&
                <p role="status" className={backendStatus === 'unavailable' ? 'text-danger small' : 'muted small'}>
                  {backendStatus === 'checking' ? 'Comprobando servicio…' : 'Servicio no disponible'}
                </p>}
            </div>}
        </div>
        {home &&
          <button
            type="button"
            className="icon-button settings-trigger"
            aria-label="Configuración"
            disabled={busy || closing}
            onClick={goSettings}
          >
            <Icon name="settings" />
          </button>}
      </div>
    </header>
    <div className="app-body">
      <nav aria-label="Navegación principal" className="side-nav">{navigation}</nav>
      <main className={'main' + (form ? ' form-screen' : '')}>
        {backendStatus === 'unavailable' && <p role="status" className="notice text-danger">Servicio no disponible. Revisá la conexión.</p>}
        {message && <p role="alert" className="notice text-danger">{message}</p>}
        {settings &&
          <AppearanceSettings
            theme={theme}
            preferenceSaved={preferenceSaved}
            onThemeChange={onThemeChange}
            onBack={goHome}
            title={student ? 'Perfil' : undefined}
          >
            {student &&
              <StudentTrainerPanel place="profile" showList={false} onShowListChange={changeStudentView} onCanChooseChange={ignoreCanChoose} />}
          </AppearanceSettings>}
        {trainer && !settings &&
          (home
            ? <>
              <header className="page-head"><h1 id="page-title" tabIndex={-1}>Hola, {user.firstName}</h1></header>
              <TrainerAlertsPanel
                onOpenRequests={() => navigate({ screen: 'requests' })}
                onOpenProgram={alert => navigate({ screen: 'program', studentId: alert.studentId, programId: alert.programId })}
                onOpenStudent={studentId => navigate({ screen: 'student', studentId })}
                onOpenWorkouts={studentId => navigate({ screen: 'workouts', studentId })}
              />
              <div className="home-links">
                <button className="routine-row" onClick={() => navigate({ screen: 'students' })}>
                  <span className="row-copy">
                    <span className="row-title">Mis alumnos</span>
                    <span className="row-meta">Planes y rutinas</span>
                  </span>
                  <Icon name="chevron" />
                </button>
                <button className="routine-row" onClick={() => navigate({ screen: 'requests' })}>
                  <span className="row-copy">
                    <span className="row-title">Solicitudes</span>
                    <span className="row-meta">Vinculación con alumnos</span>
                  </span>
                  <Icon name="chevron" />
                </button>
                <button className="routine-row" onClick={() => navigate({ screen: 'compliance' })}>
                  <span className="row-copy">
                    <span className="row-title">Cumplimiento</span>
                    <span className="row-meta">Lo realizado frente a lo prescrito</span>
                  </span>
                  <Icon name="chevron" />
                </button>
              </div>
            </>
            : route.screen === 'exercises'
              // US-025: el entrenador consulta el catálogo sin modificarlo.
              ? <ExerciseCatalogPanel readOnly onBusyChange={onBusyChange} />
              : <TrainerStudentsPanel route={route} onNavigate={navigate} onBusyChange={onBusyChange} />)}
        {!trainer && !settings && user.role === 'admin' &&
          (view === 'create-trainer'
            ? <RegistrationForm accountType="trainer" />
            : view === 'catalog'
              ? <ExerciseCatalogPanel onBusyChange={onBusyChange} />
              : reportTab !== null
              ? <ReportsPanel tab={reportTab} onTab={tab => goView(reportViews[tab])} />
              : view === 'trainers'
              ? <TrainerAccountsPanel onBusyChange={onBusyChange} onCreate={goDestination} onOpen={id => goView(`trainers/${id}`)} />
              : trainerIdOf(view) !== null
              ? <TrainerDetailPanel key={view} trainerId={trainerIdOf(view)!} onBack={goTrainers} />
              : <>
                <header className="page-head"><h1 id="page-title" tabIndex={-1}>Hola, {user.firstName}</h1></header>
                <div className="home-links">
                  <button className="routine-row" onClick={goDestination}>
                    <span className="row-copy">
                      <span className="row-title">Crear entrenador</span>
                      <span className="row-meta">Alta de cuentas de entrenadores</span>
                    </span>
                    <Icon name="chevron" />
                  </button>
                  <button className="routine-row" onClick={goTrainers}>
                    <span className="row-copy">
                      <span className="row-title">Entrenadores</span>
                      <span className="row-meta">Listado y baja de entrenadores</span>
                    </span>
                    <Icon name="chevron" />
                  </button>
                  <button className="routine-row" onClick={goCatalog}>
                    <span className="row-copy">
                      <span className="row-title">Catálogo de ejercicios</span>
                      <span className="row-meta">Alta, modificación y baja de ejercicios</span>
                    </span>
                    <Icon name="chevron" />
                  </button>
                  <button className="routine-row" onClick={goAttendance}>
                    <span className="row-copy">
                      <span className="row-title">Reportes</span>
                      <span className="row-meta">Asistencia, ocupación, actividad de los alumnos y uso del equipamiento</span>
                    </span>
                    <Icon name="chevron" />
                  </button>
                </div>
              </>)}
        {student && !settings && studentRoute.screen === 'history' &&
          <ProgramHistoryPanel
            title="Programas anteriores"
            context={user.firstName + ' ' + user.lastName}
            programId={studentHistoryId}
            loadList={getStudentHistory}
            loadDetail={getStudentHistoryDetail}
            onOpen={programId => navigateStudent({ screen: 'history', programId })}
            onBack={() => navigateStudent(studentHistoryId === undefined ? { screen: 'progress' } : { screen: 'history' })}
            backLabel={studentHistoryId === undefined ? 'Progreso' : 'Programas anteriores'}
          />}
        {student && !settings && studentWorkoutId !== undefined &&
          <WorkoutPanel
            key={studentWorkoutId}
            workoutId={studentWorkoutId}
            onBack={goHome}
            onBusyChange={onBusyChange}
          />}
        {student && !settings && studentRoute.screen === 'workouts' &&
          (studentPastWorkoutId === undefined
            ? <WorkoutHistoryPanel
              title="Progreso"
              context={user.firstName + ' ' + user.lastName}
              load={getWorkoutHistory}
              onOpen={workoutId => navigateStudent({ screen: 'workouts', workoutId })}
              tabs={progressTabs}
            />
            : <WorkoutPanel
              key={'past-' + studentPastWorkoutId}
              workoutId={studentPastWorkoutId}
              onBack={() => navigateStudent({ screen: 'workouts' })}
              onBusyChange={onBusyChange}
              backLabel="Entrenamientos"
            />)}
        {student && !settings && studentRoute.screen === 'progress' &&
          <>
            <ProgressPanel
              title="Progreso"
              context={user.firstName + ' ' + user.lastName}
              exerciseId={studentProgressId}
              load={getWorkoutProgress}
              onOpen={exerciseId => navigateStudent({ screen: 'progress', exerciseId })}
              onBack={studentProgressId === undefined ? undefined : () => navigateStudent({ screen: 'progress' })}
              backLabel="Progreso"
              tabs={progressTabs}
            />
            {/* US-014: los programas anteriores quedan accesibles, pero en segundo plano. */}
            {studentProgressId === undefined &&
              <p className="more-link"><button type="button" onClick={() => navigateStudent({ screen: 'history' })}>Ver programas anteriores</button></p>}
          </>}
        {student && !settings && !['history', 'workout', 'workouts', 'progress'].includes(studentRoute.screen) &&
          <>
            {studentRoute.screen !== 'routine' &&
              <header className="page-head"><h1 id="page-title" tabIndex={-1}>{home ? 'Hola, ' + user.firstName : 'Entrenadores'}</h1></header>}
            {studentRoute.screen !== 'trainers' &&
              <StudentPlanningPanel
                key={studentRoutineId ?? 'planning'}
                studentId={user.id}
                routineId={studentRoutineId}
                onOpenRoutine={id => navigateStudent({ screen: 'routine', routineId: id })}
                onOpenWorkout={id => navigateStudent({ screen: 'workout', workoutId: id })}
                onBack={goHome}
              />}
            {studentRoute.screen !== 'routine' &&
              <StudentTrainerPanel
                showList={studentRoute.screen === 'trainers'}
                onShowListChange={changeStudentView}
                onCanChooseChange={ignoreCanChoose}
              />}
          </>}
      </main>
    </div>
    {!form && <nav aria-label="Navegación móvil" className="bottom-nav">{navigation}</nav>}
  </div>;
}
