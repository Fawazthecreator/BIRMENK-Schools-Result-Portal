import { useEffect, useState } from 'react';
import { Printer, Eye, EyeOff, ArrowRight, ShieldCheck, LogOut, Users, BookOpen, ClipboardList, KeyRound, ArrowLeft, UserPlus, RefreshCw, UserX, Trash2, Menu } from 'lucide-react';
import { supabase } from './lib/supabase';
import * as XLSX from 'xlsx';

const roles = ['Student', 'Teacher', 'Admin'];
const psychomotorTraits = ['Handwriting', 'Sports', 'Drawing', 'Hand coordination'];
const affectiveTraits = ['Punctuality', 'Neatness', 'Honesty', 'Cooperation', 'Attentiveness', 'Respect'];
const makeTraitScores = traits => Object.fromEntries(traits.map(trait => [trait, '']));
const seniorCommonCompulsoryNames = ['economics', 'mathematics', 'maths', 'english', 'english language', 'digital technologies', 'civic education', 'trade subject'];
const seniorDepartmentCompulsoryNames = {
  science: ['physics', 'chemistry', 'biology'],
  arts: ['literature in english', 'government', 'yoruba', 'christian religious studies (crs)'],
  commercial: ['accounting', 'commerce', 'marketing']
};
const getCompulsorySeniorSubjectIds = (subjects, department) => {
  if (!department || !seniorDepartmentCompulsoryNames[department]) return [];
  const requiredNames = [...seniorCommonCompulsoryNames, ...seniorDepartmentCompulsoryNames[department]];
  return subjects.filter(subject => requiredNames.includes(String(subject.name || '').trim().toLowerCase())).map(subject => subject.id);
};

const getAutomaticGrade = total => {
  if (total === null || total === undefined || total === '' || !Number.isFinite(Number(total))) return '—';
  const score = Number(total);
  if (score < 0 || score > 100) return '—';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  if (score >= 50) return 'D';
  if (score >= 40) return 'E';
  return 'F';
};
const printScoreListPdf = ({ title, className, sessionName, termName, rows, subjects }) => {
  const win = window.open('', '_blank');
  if (!win) { window.alert('Allow pop-ups to print the PDF score list.'); return; }
  const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const headers = ['Student', 'Admission no.', 'Overall %', 'Position'].concat(subjects.map(x => x.name));
  const body = rows.map(row => {
    const cells = subjects.map(subject => {
      const score = row.subjects.find(item => item.subjectId === subject.id);
      if (!score) return '<td>—</td>';
      const total = score.ca !== '' && score.ca != null && score.exam !== '' && score.exam != null ? Number(score.ca) + Number(score.exam) : null;
      return '<td>' + (total == null ? 'Pending' : esc(score.ca) + ' / ' + esc(score.exam) + ' / ' + total) + '</td>';
    }).join('');
    return '<tr><td>' + esc(row.studentName) + '</td><td>' + esc(row.admissionNumber || '—') + '</td><td>' + (row.overallPercentage == null ? 'Pending' : row.overallPercentage.toFixed(2) + '%') + '</td><td>' + (row.classPosition || 'Pending') + '</td>' + cells + '</tr>';
  }).join('');
  win.document.write('<html><head><title>' + esc(title) + '</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial}table{border-collapse:collapse;width:100%;font-size:9px}th,td{border:1px solid #777;padding:5px}th{background:#eee}</style></head><body><h2>' + esc(title) + '</h2><p>' + esc(className) + ' · ' + esc(sessionName) + ' · ' + esc(termName) + '</p><table><thead><tr>' + headers.map(x => '<th>' + esc(x) + '</th>').join('') + '</tr></thead><tbody>' + body + '</tbody></table><p>Generated ' + esc(new Date().toLocaleString()) + '</p></body></html>');
  win.document.close();
  win.focus();
  win.print();
};
const getPrincipalRemark = average => {
  if (average === null || average === undefined || average === '' || !Number.isFinite(Number(average))) return 'Pending';
  const score = Number(average);
  if (score < 0 || score > 100) return 'Pending';
  if (score >= 80) return 'Excellent result keep it up';
  if (score >= 70) return 'A very good result, you can always do better';
  if (score >= 60) return 'A good result put in more effort for better grades';
  if (score >= 50) return 'An average performance, put in more effort';
  if (score >= 40) return 'Fair result, you can do better than this';
  return 'Performance is below average. Needs serious improvement next term.';
};

const adminSections = [
  { id: 'users', icon: Users, title: 'User management', description: 'Create and manage student and teacher accounts.' },
  { id: 'classes', icon: BookOpen, title: 'Classes & subjects', description: 'Organise classes, subjects and teacher assignments.' },
  { id: 'enrolments', icon: Users, title: 'Sessions & enrolment', description: 'Create academic sessions, terms and place students in classes.' },
  { id: 'senior-subjects', icon: BookOpen, title: 'Senior subject corrections', description: 'Review and correct saved Senior Secondary department choices.' },
  { id: 'results', icon: ClipboardList, title: 'Results management', description: 'Manage assessment marks and publish term results.' },
  { id: 'codes', icon: KeyRound, title: 'Result access codes', description: 'Generate one secure code per student for each term.' },
];

export default function App() {
  const [role, setRole] = useState('Student');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryPasswordConfirm, setRecoveryPasswordConfirm] = useState('');
  const [section, setSection] = useState('home');
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userForm, setUserForm] = useState({ full_name: '', email: '', password: '', role: 'student', admission_number: '', staff_number: '' });
  const [userNotice, setUserNotice] = useState('');
  const [editingStudentId, setEditingStudentId] = useState('');
  const [studentEditForm, setStudentEditForm] = useState({ full_name: '', email: '', admission_number: '' });
  const [userBusy, setUserBusy] = useState(false);
  const [userCategory, setUserCategory] = useState('active-students');
  const [adminStudentSearch, setAdminStudentSearch] = useState('');
  const [schoolClasses, setSchoolClasses] = useState([]);
  const [schoolSubjects, setSchoolSubjects] = useState([]);
  const [schoolTeachers, setSchoolTeachers] = useState([]);
  const [classTeacherAssignments, setClassTeacherAssignments] = useState([]);
  const [academicBusy, setAcademicBusy] = useState(false);
  const [academicNotice, setAcademicNotice] = useState('');
  const [newClassName, setNewClassName] = useState('');
  const [newClassSection, setNewClassSection] = useState('primary');
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectSection, setNewSubjectSection] = useState('primary');
  const schoolSections = [{ value: 'creche', label: 'Crèche' }, { value: 'nursery', label: 'Nursery' }, { value: 'primary', label: 'Primary' }, { value: 'junior', label: 'Junior Secondary' }, { value: 'senior', label: 'Senior Secondary' }];
  const seniorDepartments = [{ value: 'science', label: 'Science' }, { value: 'arts', label: 'Arts' }, { value: 'commercial', label: 'Commercial' }];
  const [assignmentForm, setAssignmentForm] = useState({ teacher_id: '', class_id: '', subject_id: '' });
  const [teacherRoster, setTeacherRoster] = useState([]);
  const [teacherClassScoreRows, setTeacherClassScoreRows] = useState([]);
  const [teacherClassSubjectColumns, setTeacherClassSubjectColumns] = useState([]);
  const [teacherClassScoresBusy, setTeacherClassScoresBusy] = useState(false);
  const [teacherStudentId, setTeacherStudentId] = useState('');
  const [teacherSubjectOptions, setTeacherSubjectOptions] = useState([]);
  const [teacherSelectedSubjects, setTeacherSelectedSubjects] = useState([]);
  const [teacherDepartment, setTeacherDepartment] = useState('');
  const [teacherWorkspaceBusy, setTeacherWorkspaceBusy] = useState(false);
  const [teacherWorkspaceNotice, setTeacherWorkspaceNotice] = useState('');
  const [academicSessions, setAcademicSessions] = useState([]);
  const academicSessionChoices = [...new Set([...Array.from({ length: 26 }, (_, i) => { const year = new Date().getFullYear() - 3 + i; return `${year}/${year + 1}`; }), ...academicSessions.map(item => item.name)])].sort((a, b) => Number(a.slice(0, 4)) - Number(b.slice(0, 4)));
  const [academicTerms, setAcademicTerms] = useState([]);
  const [currentTermSelectionId, setCurrentTermSelectionId] = useState('');
  const [currentSessionSelectionId, setCurrentSessionSelectionId] = useState('');
  const [enrollableStudents, setEnrollableStudents] = useState([]);
  const [existingEnrollments, setExistingEnrollments] = useState([]);
  const [sessionForm, setSessionForm] = useState({ name: '', is_current: true });
  const [enrollmentForm, setEnrollmentForm] = useState({ student_id: '', class_id: '', session_id: '' });
  const [selectedEnrollmentStudents, setSelectedEnrollmentStudents] = useState([]);
  const [enrollmentNotice, setEnrollmentNotice] = useState('');
  const [enrollmentBusy, setEnrollmentBusy] = useState(false);
  const [resultSessions, setResultSessions] = useState([]);
  const [resultTerms, setResultTerms] = useState([]);
  const [resultClasses, setResultClasses] = useState([]);
  const [resultSessionId, setResultSessionId] = useState('');
  const [resultTermId, setResultTermId] = useState('');
  const [resultClassId, setResultClassId] = useState('');
  const [adminReportRows, setAdminReportRows] = useState([]);
  const [adminResultsBusy, setAdminResultsBusy] = useState(false);
  const [adminResultsNotice, setAdminResultsNotice] = useState('');
  const [reportSavingId, setReportSavingId] = useState('');
  const [adminSelectedEnrollmentId, setAdminSelectedEnrollmentId] = useState('');
  const [adminScoreSubjectId, setAdminScoreSubjectId] = useState('');
  const [adminScoreForm, setAdminScoreForm] = useState({ ca: '', exam: '' });
  const [scoreImportSubjectId, setScoreImportSubjectId] = useState('');
  const [scoreImportRows, setScoreImportRows] = useState([]);
  const [scoreImportErrors, setScoreImportErrors] = useState([]);
  const [scoreImportBusy, setScoreImportBusy] = useState(false);
  const [scoreImportNotice, setScoreImportNotice] = useState('');
  const [scoreImportFileName, setScoreImportFileName] = useState('');

  const [teacherTermOptions, setTeacherTermOptions] = useState([]);
  const [teacherTermId, setTeacherTermId] = useState('');
  const [teacherScoreSubjectId, setTeacherScoreSubjectId] = useState('');
  const [teacherScoreForm, setTeacherScoreForm] = useState({ ca: '', exam: '' });
  const [teacherScoreBusy, setTeacherScoreBusy] = useState(false);
  const [teacherPsychomotor, setTeacherPsychomotor] = useState(() => makeTraitScores(psychomotorTraits));
  const [teacherAffective, setTeacherAffective] = useState(() => makeTraitScores(affectiveTraits));
  const [teacherRemark, setTeacherRemark] = useState('');
  const [teacherDaysOpened, setTeacherDaysOpened] = useState('');
  const [teacherDaysAttended, setTeacherDaysAttended] = useState('');
  const [teacherReportBusy, setTeacherReportBusy] = useState(false);
  const [codeSessions, setCodeSessions] = useState([]);
  const [codeTerms, setCodeTerms] = useState([]);
  const [codeTermId, setCodeTermId] = useState('');
  const [generatedCodes, setGeneratedCodes] = useState([]);
  const [codesBusy, setCodesBusy] = useState(false);
  const [codesNotice, setCodesNotice] = useState('');
  const [studentEnrollment, setStudentEnrollment] = useState(null);
  const [studentSubjectRows, setStudentSubjectRows] = useState([]);
  const [studentSubjectDepartment, setStudentSubjectDepartment] = useState('');
  const [studentSubjectSelectedIds, setStudentSubjectSelectedIds] = useState([]);
  const [studentSubjectSelectionSaved, setStudentSubjectSelectionSaved] = useState(false);
  const [studentSubjectBusy, setStudentSubjectBusy] = useState(false);
  const [studentTermOptions, setStudentTermOptions] = useState([]);
  const [studentTermId, setStudentTermId] = useState('');
  const [studentCaResults, setStudentCaResults] = useState([]);
  const [studentUnlockedResults, setStudentUnlockedResults] = useState([]);
  const [studentAccessCode, setStudentAccessCode] = useState('');
  const [studentReportCard, setStudentReportCard] = useState(null);
  const [studentPerformanceSummary, setStudentPerformanceSummary] = useState(null);
  const [studentAnnouncements, setStudentAnnouncements] = useState([]);
  const [studentPortalBusy, setStudentPortalBusy] = useState(false);
  const [studentPortalNotice, setStudentPortalNotice] = useState('');
  const [studentResultsUnlocked, setStudentResultsUnlocked] = useState(false);
  const [seniorCorrectionRows, setSeniorCorrectionRows] = useState([]);
  const [seniorCorrectionSubjects, setSeniorCorrectionSubjects] = useState([]);
  const [seniorCorrectionDepartments, setSeniorCorrectionDepartments] = useState({});
  const [seniorCorrectionSelections, setSeniorCorrectionSelections] = useState({});
  const [seniorCorrectionBusy, setSeniorCorrectionBusy] = useState(false);
  const [seniorCorrectionNotice, setSeniorCorrectionNotice] = useState('');


  async function loadProfile(user) {
    if (!supabase || !user) { setProfile(null); return; }
    const { data, error } = await supabase.from('profiles')
      .select('id, full_name, email, role, admission_number, staff_number, is_active')
      .eq('id', user.id).single();
    if (error) {
      setProfile(null);
      setNotice('Your account was authenticated, but its school profile could not be loaded. Contact the administrator.');
      return;
    }
    if (data.is_active === false) {
      await supabase.auth.signOut();
      setProfile(null);
      setNotice('This account has been deactivated. Contact the school administrator.');
      return;
    }
    setProfile(data);
    setRole(data.role === 'admin' ? 'Admin' : data.role === 'teacher' ? 'Teacher' : 'Student');
  }

  useEffect(() => {
    if (!supabase) { setCheckingSession(false); return undefined; }
    let active = true;
    const recoveryLink = window.location.hash.includes('type=recovery') || new URLSearchParams(window.location.search).has('code');
    if (recoveryLink) setPasswordRecoveryMode(true);
    supabase.auth.getSession().then(async ({ data }) => {
      if (active && data.session && !recoveryLink) await loadProfile(data.session.user);
      if (active) setCheckingSession(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
        setProfile(null);
        setSection('home');
        setNotice('');
        setCheckingSession(false);
        return;
      }
      if (session?.user && !recoveryLink) window.setTimeout(() => { if (active) loadProfile(session.user); }, 0);
      else if (!session) { setProfile(null); setSection('home'); }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  // Sign out after 15 minutes without activity.
  useEffect(() => {
    if (!supabase || !profile) return undefined;
    const idleLimit = 15 * 60 * 1000;
    let timeoutId;

    const signOutForInactivity = async () => {
      await supabase.auth.signOut();
      setProfile(null);
      setSection('home');
      setNotice('You were signed out because of 15 minutes of inactivity. Please sign in again.');
    };

    const resetIdleTimer = () => {
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(signOutForInactivity, idleLimit);
    };

    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    activityEvents.forEach(eventName => window.addEventListener(eventName, resetIdleTimer, { passive: true }));
    resetIdleTimer();

    return () => {
      window.clearTimeout(timeoutId);
      activityEvents.forEach(eventName => window.removeEventListener(eventName, resetIdleTimer));
    };
  }, [profile?.id]);

  async function handleSubmit(event) {
    event.preventDefault(); setNotice('');
    if (!supabase) { setNotice('Supabase is not configured. Check the Vercel environment variables.'); return; }
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) { setNotice(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message); setLoading(false); return; }
    const { data: userProfile, error: profileError } = await supabase.from('profiles')
      .select('id, full_name, email, role, admission_number, staff_number, is_active').eq('id', data.user.id).single();
    if (profileError || !userProfile || userProfile.is_active === false) {
      await supabase.auth.signOut(); setNotice(userProfile?.is_active === false ? 'This account has been deactivated. Contact the school administrator.' : 'Your login is valid, but no school profile was found. Contact the administrator.');
      setLoading(false); return;
    }
    if (userProfile.role !== role.toLowerCase()) {
      await supabase.auth.signOut(); setNotice(`This account is not registered as ${role}. Choose the correct account type.`);
      setLoading(false); return;
    }
    setProfile(userProfile); setPassword(''); setLoading(false);
  }

  async function handleForgotPassword() {
    setNotice('');
    const recoveryEmail = email.trim();
    if (!recoveryEmail) {
      setNotice('Enter your email address first, then select Forgot password.');
      return;
    }
    if (!supabase) {
      setNotice('Password recovery is unavailable because Supabase is not configured.');
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(recoveryEmail, {
      redirectTo: 'https://www.birmenkschools.com.ng',
    });
    setLoading(false);
    if (error) {
      setNotice(`Could not send the recovery email: ${error.message}`);
      return;
    }
    setNotice('If an account exists for that email, a password recovery link has been sent. Check your inbox and spam folder.');
  }

  async function handlePasswordUpdate(event) {
    event.preventDefault();
    setNotice('');
    if (recoveryPassword.length < 8) {
      setNotice('Your new password must contain at least 8 characters.');
      return;
    }
    if (recoveryPassword !== recoveryPasswordConfirm) {
      setNotice('The passwords do not match. Please try again.');
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password: recoveryPassword });
    if (error) {
      setNotice(`Could not update your password: ${error.message}`);
      setLoading(false);
      return;
    }
    await supabase.auth.signOut();
    setPasswordRecoveryMode(false);
    setRecoveryPassword('');
    setRecoveryPasswordConfirm('');
    setPassword('');
    setNotice('Your password has been updated. Sign in with your new password.');
    setLoading(false);
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  async function handleSignOut() {
    if (supabase) await supabase.auth.signOut();
    setProfile(null); setSection('home'); setNotice('You have signed out.');
  }

  function startEditStudent(user) {
    setEditingStudentId(user.id);
    setStudentEditForm({ full_name: user.full_name || '', email: user.email || '', admission_number: user.admission_number || '' });
    setUserNotice('');
  }

  async function saveStudentDetails(event) {
    event.preventDefault();
    if (!editingStudentId) return;
    const fullName = studentEditForm.full_name.trim();
    const email = studentEditForm.email.trim().toLowerCase();
    if (!fullName || !email) {
      setUserNotice('Enter the student name and email address.');
      return;
    }
    setUserBusy(true); setUserNotice('');
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionError || !accessToken) throw new Error('Your admin session has expired. Sign in again.');
      const { data, error } = await supabase.functions.invoke('admin-update-student', {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: {
          student_id: editingStudentId,
          full_name: fullName,
          email,
          admission_number: studentEditForm.admission_number.trim() || null
        }
      });
      if (error || data?.error) throw new Error(data?.error || error?.context?.message || error?.message || 'Could not update student details.');
      setUserNotice('Student name, email and admission number updated successfully.');
      setEditingStudentId('');
      await loadUsers();
    } catch (error) {
      setUserNotice(error?.message || 'Could not update student details.');
    } finally { setUserBusy(false); }
  }

  async function loadUsers() {
    if (!supabase) return;
    setUsersLoading(true); setUserNotice('');
    const { data, error } = await supabase.from('profiles')
      .select('id, full_name, email, role, admission_number, staff_number, is_active, created_at')
      .order('created_at', { ascending: false });
    if (error) setUserNotice(error.message);
    else setUsers(data || []);
    setUsersLoading(false);
  }

  useEffect(() => {
    if (profile?.role === 'admin' && section === 'users') loadUsers();
  }, [profile?.id, section]);


  async function loadStudentPortal() {
    if (!supabase || profile?.role !== 'student') return;
    setStudentPortalBusy(true); setStudentPortalNotice('');
    try {
      const [{ data: enrollments, error: enrollmentError }, { data: sessions, error: sessionError }, { data: terms, error: termError }, { data: announcements }] = await Promise.all([
        supabase.from('student_enrollments').select('id,session_id,class_id,created_at').eq('student_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('academic_sessions').select('id,name,is_current').order('created_at', { ascending: false }),
        supabase.from('terms').select('id,name,session_id,is_current,starts_on').order('starts_on', { ascending: false }),
        supabase.from('announcements').select('id,title,body,published_at').eq('is_published', true).contains('audience', ['student']).order('published_at', { ascending: false }).limit(5)
      ]);
      if (enrollmentError) throw enrollmentError;
      if (sessionError) throw sessionError;
      if (termError) throw termError;
      const activeSession = (sessions || []).find(x => x.is_current);
      let chosenEnrollment = (enrollments || []).find(x => x.session_id === activeSession?.id) || (enrollments || [])[0] || null;
      if (chosenEnrollment) {
        const [{ data: classData, error: classError }, { data: sessionData, error: sessionDataError }] = await Promise.all([
          supabase.from('classes').select('name,school_section').eq('id', chosenEnrollment.class_id).maybeSingle(),
          supabase.from('academic_sessions').select('name').eq('id', chosenEnrollment.session_id).maybeSingle()
        ]);
        if (classError) throw classError;
        if (sessionDataError) throw sessionDataError;
        chosenEnrollment = { ...chosenEnrollment, class_name: classData?.name || '', school_section: classData?.school_section || '', session_name: sessionData?.name || '' };
      }
      setStudentEnrollment(chosenEnrollment);
      setStudentAnnouncements(announcements || []);
      if (chosenEnrollment?.school_section === 'senior') {
        const { data: subjectRows, error: subjectError } = await supabase.rpc('student_get_subject_selection');
        if (subjectError) throw subjectError;
        const rows = subjectRows || [];
        const savedIds = rows.filter(row => row.is_selected).map(row => row.subject_id);
        const saved = Boolean(rows[0]?.department && savedIds.length);
        setStudentSubjectRows(rows);
        setStudentSubjectDepartment(rows[0]?.department || '');
        setStudentSubjectSelectedIds(savedIds);
        setStudentSubjectSelectionSaved(saved);
        if (!saved) setSection('subjects');
      } else {
        setStudentSubjectRows([]);
        setStudentSubjectDepartment('');
        setStudentSubjectSelectedIds([]);
        setStudentSubjectSelectionSaved(false);
      }
      const sessionTerms = (terms || []).filter(x => x.session_id === chosenEnrollment?.session_id);
      setStudentTermOptions(sessionTerms);
      setStudentTermId(current => current && sessionTerms.some(x => x.id === current) ? current : (sessionTerms.find(x => x.is_current)?.id || sessionTerms[0]?.id || ''));
    } catch (error) {
      setStudentPortalNotice(error?.message || 'Could not load your student portal.');
    } finally { setStudentPortalBusy(false); }
  }

  async function saveStudentSubjectSelection() {
    if (!studentSubjectDepartment) {
      setStudentPortalNotice('Choose your Senior Secondary department.');
      return;
    }
    const compulsoryIds = mandatorySeniorSubjectIds(
      studentSubjectRows.map(row => ({ id: row.subject_id, name: row.subject_name })),
      studentSubjectDepartment
    );
    const selectedIds = [...new Set([...studentSubjectSelectedIds, ...compulsoryIds])];
    if (!selectedIds.length) {
      setStudentPortalNotice('Select your subjects before saving.');
      return;
    }
    setStudentSubjectBusy(true);
    setStudentPortalNotice('');
    try {
      const { error } = await supabase.rpc('student_save_subject_selection', {
        target_department: studentSubjectDepartment,
        target_subject_ids: selectedIds
      });
      if (error) throw error;
      const { data, error: reloadError } = await supabase.rpc('student_get_subject_selection');
      if (reloadError) throw reloadError;
      const rows = data || [];
      setStudentSubjectRows(rows);
      setStudentSubjectSelectedIds(rows.filter(row => row.is_selected).map(row => row.subject_id));
      setStudentSubjectDepartment(rows[0]?.department || studentSubjectDepartment);
      setStudentSubjectSelectionSaved(true);
      setStudentPortalNotice('Your department and subject combination have been saved successfully.');
      setSection('home');
    } catch (error) {
      setStudentPortalNotice(error?.message || 'Could not save your subject combination.');
    } finally {
      setStudentSubjectBusy(false);
    }
  }

  async function loadStudentTermResults(termId) {
    if (!termId) return;
    setStudentPortalBusy(true); setStudentPortalNotice('');
    setStudentResultsUnlocked(false); setStudentUnlockedResults([]); setStudentAccessCode('');
    setStudentReportCard(null);
    setStudentPerformanceSummary(null);
    try {
      const [
        { data: caRows, error: caError },
        { data: reportRows, error: reportError },
        { data: unlockedRows, error: unlockError },
        { data: performanceRows, error: performanceError }
      ] = await Promise.all([
        supabase.rpc('get_student_ca_results', { target_term_id: termId }),
        supabase.rpc('student_get_published_report_card', { target_term_id: termId }),
        supabase.rpc('get_student_unlocked_results', { target_term_id: termId, submitted_code: null }),
        supabase.rpc('student_get_term_performance_summary', { target_term_id: termId })
      ]);
      if (caError) throw caError;
      if (reportError) throw reportError;
      if (performanceError) throw performanceError;
      if (unlockError && !unlockError.message?.includes('A result access code is required')) throw unlockError;
      setStudentCaResults(caRows || []);
      setStudentReportCard(reportRows?.[0] || null);
      setStudentPerformanceSummary(performanceRows?.[0] || null);
      if (!unlockError) {
        setStudentUnlockedResults(unlockedRows || []);
        setStudentResultsUnlocked(true);
      } else {
        setStudentUnlockedResults([]);
        setStudentResultsUnlocked(false);
      }
    } catch (error) {
      setStudentCaResults([]);
      setStudentPerformanceSummary(null);
      setStudentPortalNotice(error?.message || 'Could not load published results for this term.');
    } finally { setStudentPortalBusy(false); }
  }

  async function unlockStudentResults() {
    if (!studentTermId || !studentAccessCode.trim()) {
      setStudentPortalNotice('Enter your term result access code.');
      return;
    }
    setStudentPortalBusy(true); setStudentPortalNotice('');
    try {
      const { data, error } = await supabase.rpc('get_student_unlocked_results', {
        target_term_id: studentTermId, submitted_code: studentAccessCode.trim()
      });
      if (error) throw error;
      setStudentUnlockedResults(data || []);
      setStudentResultsUnlocked(true);
      setStudentPortalNotice('Your examination scores and totals are now unlocked for this term.');
    } catch (error) {
      setStudentResultsUnlocked(false); setStudentUnlockedResults([]);
      setStudentPortalNotice(error?.message || 'Could not unlock your results.');
    } finally { setStudentPortalBusy(false); }
  }

  useEffect(() => {
    if (profile?.role === 'student') loadStudentPortal();
  }, [profile?.id]);

  useEffect(() => {
    if (profile?.role === 'student' && studentTermId) loadStudentTermResults(studentTermId);
  }, [profile?.id, section, studentTermId]);

  function mandatorySeniorSubjectIds(subjects, department) {
    const requiredNames = ['mathematics', 'maths', 'english', 'english language', 'economics', 'digital technologies', 'civic education', 'trade subject'];
    if (department === 'science') requiredNames.push('physics', 'chemistry', 'biology');
    if (department === 'arts') requiredNames.push('literature in english', 'government', 'yoruba', 'christian religious studies (crs)');
    if (department === 'commercial') requiredNames.push('accounting', 'commerce', 'marketing');
    return (subjects || []).filter(subject => {
      const name = String(subject.name || '').trim().toLowerCase();
      return requiredNames.includes(name);
    }).map(subject => subject.id);
  }

  async function loadTeacherWorkspace(preferredId = '') {
    if (!supabase) return;
    setTeacherWorkspaceBusy(true);
    setTeacherWorkspaceNotice('');
    try {
      const { data: roster, error: rosterError } = await supabase.rpc('teacher_get_class_roster');
      if (rosterError) throw rosterError;
      setTeacherRoster(roster || []);
      const [{ data: terms, error: termsError }, { data: sessions, error: sessionsError }] = await Promise.all([
        supabase.from('terms').select('id,name,session_id,is_current').order('name'),
        supabase.from('academic_sessions').select('id,name')
      ]);
      if (termsError) throw termsError;
      if (sessionsError) throw sessionsError;
      const sessionNames = new Map((sessions || []).map(session => [session.id, session.name]));
      const termsWithSessions = (terms || []).map(term => ({ ...term, session_name: sessionNames.get(term.session_id) || 'Academic session' }));
      setTeacherTermOptions(termsWithSessions);
      const rosterSession = (roster || []).find(x => x.enrollment_id === (preferredId || teacherStudentId))?.session_id || (roster || [])[0]?.session_id;
      const sessionTerms = (terms || []).filter(x => x.session_id === rosterSession);
      setTeacherTermId(current => current && sessionTerms.some(x => x.id === current) ? current : (sessionTerms.find(x => x.is_current)?.id || sessionTerms[0]?.id || ''));

      const chosen = (roster || []).find(x => x.enrollment_id === (preferredId || teacherStudentId)) || (roster || [])[0];
      if (!chosen) {
        setTeacherStudentId('');
        setTeacherSubjectOptions([]);
        setTeacherSelectedSubjects([]);
        setTeacherDepartment('');
        setTeacherWorkspaceNotice('No students are enrolled in your assigned class yet. Ask the administrator to place students in your class roster.');
        return;
      }
      setTeacherStudentId(chosen.enrollment_id);
      setTeacherDepartment(chosen.department || '');
      const { data: subjects, error: subjectError } = await supabase.from('subjects')
        .select('id,name,school_section').eq('school_section', chosen.school_section).order('name');
      if (subjectError) throw subjectError;
      if (chosen.school_section === 'senior') {
        setTeacherSubjectOptions(subjects || []);
        const { data: selected, error: selectedError } = await supabase.rpc('teacher_get_student_subjects', { target_enrollment_id: chosen.enrollment_id });
        if (selectedError) throw selectedError;
        const savedIds = (selected || []).map(x => x.subject_id);
        const requiredIds = mandatorySeniorSubjectIds(subjects || [], chosen.department || '');
        setTeacherSelectedSubjects([...new Set([...savedIds, ...requiredIds])]);
      } else {
        const { data: classSubjects, error: classSubjectError } = await supabase.rpc('teacher_get_student_subjects', { target_enrollment_id: chosen.enrollment_id });
        if (classSubjectError) throw classSubjectError;
        const applicableSubjects = (classSubjects || []).map(x => ({ id: x.subject_id, name: x.subject_name, school_section: x.school_section }));
        setTeacherSubjectOptions(applicableSubjects);
        setTeacherSelectedSubjects(applicableSubjects.map(x => x.id));
      }
    } catch (error) {
      setTeacherWorkspaceNotice(error?.message || 'Could not load your assigned class.');
    } finally {
      setTeacherWorkspaceBusy(false);
    }
  }

  useEffect(() => {
    if (profile?.role !== 'teacher' || section !== 'results' || !teacherStudentId || !teacherTermId) return;
    let active = true;
    (async () => {
      setTeacherPsychomotor(makeTraitScores(psychomotorTraits));
      setTeacherAffective(makeTraitScores(affectiveTraits));
      setTeacherRemark('');
      setTeacherDaysOpened('');
      setTeacherDaysAttended('');
      const { data, error } = await supabase.from('student_term_reports')
        .select('psychomotor_scores,affective_scores,teacher_remark,days_school_opened,days_attended')
        .eq('enrollment_id', teacherStudentId).eq('term_id', teacherTermId).maybeSingle();
      if (!active) return;
      if (error) { setTeacherWorkspaceNotice(error.message); return; }
      if (data) {
        setTeacherPsychomotor({ ...makeTraitScores(psychomotorTraits), ...(data.psychomotor_scores || {}) });
        setTeacherAffective({ ...makeTraitScores(affectiveTraits), ...(data.affective_scores || {}) });
        setTeacherRemark(data.teacher_remark || '');
        setTeacherDaysOpened(data.days_school_opened ?? '');
        setTeacherDaysAttended(data.days_attended ?? '');
      }
    })();
    return () => { active = false; };
  }, [profile?.id, section, teacherStudentId, teacherTermId]);

  async function saveTeacherReportDetails() {
    if (!teacherStudentId || !teacherTermId) return;
    if (!teacherTermOptions.find(term => term.id === teacherTermId)?.is_current) {
      setTeacherWorkspaceNotice('This is a previous term. Teachers can view it but cannot edit it.');
      return;
    }
    const daysOpened = teacherDaysOpened === '' ? null : Number(teacherDaysOpened);
    const daysAttended = teacherDaysAttended === '' ? null : Number(teacherDaysAttended);
    if (!Number.isInteger(daysOpened) || daysOpened < 0 || !Number.isInteger(daysAttended) || daysAttended < 0 || daysAttended > daysOpened) {
      setTeacherWorkspaceNotice('Enter valid attendance: days attended must be between 0 and days school opened.');
      return;
    }
    for (const [traits, scores] of [[psychomotorTraits, teacherPsychomotor], [affectiveTraits, teacherAffective]]) {
      for (const trait of traits) {
        const value = scores[trait];
        if (value === '' || !Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > 5) {
          setTeacherWorkspaceNotice('Please score every psychomotor and affective trait from 1 to 5.');
          return;
        }
      }
    }
    setTeacherReportBusy(true);
    setTeacherWorkspaceNotice('');
    try {
      const { data: existingReport, error: reportReadError } = await supabase.from('student_term_reports')
        .select('principal_remark,status').eq('enrollment_id', teacherStudentId).eq('term_id', teacherTermId).maybeSingle();
      if (reportReadError) throw reportReadError;
      if (existingReport?.status === 'published') throw new Error('This report has already been published. Ask the administrator if a correction is needed.');
      const { error } = await supabase.from('student_term_reports').upsert({
        enrollment_id: teacherStudentId, term_id: teacherTermId,
        principal_remark: existingReport?.principal_remark || '',
        days_school_opened: daysOpened, days_attended: daysAttended,
        psychomotor_scores: Object.fromEntries(Object.entries(teacherPsychomotor).map(([key,value]) => [key, Number(value)])),
        affective_scores: Object.fromEntries(Object.entries(teacherAffective).map(([key,value]) => [key, Number(value)])),
        teacher_remark: teacherRemark.trim(), teacher_id: profile.id, status: 'draft',
        updated_by: profile.id, updated_at: new Date().toISOString()
      }, { onConflict: 'enrollment_id,term_id' });
      if (error) throw error;
      setTeacherWorkspaceNotice('Attendance, assessment traits and class teacher remark saved.');
    } catch (error) {
      setTeacherWorkspaceNotice(error?.message || 'Could not save the report-card details.');
    } finally { setTeacherReportBusy(false); }
  }

  async function saveTeacherStudentSubjects() {
    if (!teacherStudentId) return;
    setTeacherWorkspaceBusy(true);
    setTeacherWorkspaceNotice('');
    try {
      const { error } = await supabase.rpc('teacher_set_student_subjects', {
        target_enrollment_id: teacherStudentId,
        target_subject_ids: [...new Set([...teacherSelectedSubjects, ...mandatorySeniorSubjectIds(teacherSubjectOptions, teacherDepartment)])]
      });
      if (error) throw error;
      setTeacherWorkspaceNotice("This student's subject combination has been saved.");
      await loadTeacherWorkspace(teacherStudentId);
    } catch (error) {
      setTeacherWorkspaceNotice(error?.message || "Could not save this student's subjects.");
    } finally {
      setTeacherWorkspaceBusy(false);
    }
  }

  async function saveTeacherStudentDepartment(nextDepartment) {
    if (!teacherStudentId) return;
    setTeacherDepartment(nextDepartment);
    setTeacherSelectedSubjects(current => [...new Set([...current, ...mandatorySeniorSubjectIds(teacherSubjectOptions, nextDepartment)])]);
    setTeacherWorkspaceBusy(true);
    setTeacherWorkspaceNotice('');
    try {
      const { error } = await supabase.rpc('teacher_set_student_department', {
        target_enrollment_id: teacherStudentId,
        target_department: nextDepartment
      });
      if (error) throw error;
      setTeacherRoster(rows => rows.map(row => row.enrollment_id === teacherStudentId ? { ...row, department: nextDepartment } : row));
      setTeacherWorkspaceNotice('Department saved. Select the exact subjects this student offers below.');
    } catch (error) {
      setTeacherWorkspaceNotice(error?.message || "Could not save this student's department.");
    } finally {
      setTeacherWorkspaceBusy(false);
    }
  }

  useEffect(() => {
    if (profile?.role === 'teacher' && (section === 'subjects' || section === 'results')) loadTeacherWorkspace();
  }, [profile?.id, section]);

  useEffect(() => {
    if (profile?.role !== 'teacher' || section !== 'results' || !teacherTermId || !teacherRoster.length) {
      setTeacherClassScoreRows([]);
      setTeacherClassSubjectColumns([]);
      return;
    }
    let active = true;
    (async () => {
      setTeacherClassScoresBusy(true);
      setTeacherWorkspaceNotice('');
      try {
        const termSessionId = teacherTermOptions.find(term => term.id === teacherTermId)?.session_id;
        const classStudents = teacherRoster.filter(row => !termSessionId || row.session_id === termSessionId);
        const subjectLists = await Promise.all(classStudents.map(async row => {
          const { data, error } = await supabase.rpc('teacher_get_student_subjects', { target_enrollment_id: row.enrollment_id });
          if (error) throw error;
          return [row.enrollment_id, data || []];
        }));
        const subjectsByStudent = Object.fromEntries(subjectLists);
        const subjectMap = new Map();
        subjectLists.forEach(([, subjects]) => subjects.forEach(subject => subjectMap.set(subject.subject_id, subject.subject_name)));
        const columns = [...subjectMap.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
        const enrollmentIds = classStudents.map(row => row.enrollment_id);
        let resultRows = [];
        if (enrollmentIds.length) {
          const { data, error } = await supabase.from('results')
            .select('enrollment_id,subject_id,ca_score,exam_score,status')
            .eq('term_id', teacherTermId).in('enrollment_id', enrollmentIds);
          if (error) throw error;
          resultRows = data || [];
        }
        const scoreMap = new Map(resultRows.map(result => [`${result.enrollment_id}:${result.subject_id}`, result]));
        const matrix = classStudents.map(student => {
          const offered = (subjectsByStudent[student.enrollment_id] || []).map(subject => subject.subject_id);
          const scores = {};
          offered.forEach(subjectId => { scores[subjectId] = scoreMap.get(`${student.enrollment_id}:${subjectId}`) || null; });
          const complete = offered.length > 0 && offered.every(id => scores[id]?.ca_score != null && scores[id]?.exam_score != null);
          const overallPercentage = complete ? offered.reduce((sum, id) => sum + Number(scores[id].ca_score) + Number(scores[id].exam_score), 0) / offered.length : null;
          return { ...student, studentName: student.student_name, admissionNumber: student.admission_number || '', subjects: offered.map(id => ({ subjectId: id, ca: scores[id]?.ca_score ?? '', exam: scores[id]?.exam_score ?? '' })), overallPercentage, classPosition: null, offeredSubjectIds: offered, scores };
        });
        const ranked = matrix.filter(row => row.overallPercentage != null).slice().sort((a,b) => b.overallPercentage-a.overallPercentage);
        let previous = null; let position = 0;
        ranked.forEach((row,index) => { position = previous !== null && row.overallPercentage === previous ? position : index + 1; row.classPosition = position; previous = row.overallPercentage; });
        if (active) {
          setTeacherClassSubjectColumns(columns);
          setTeacherClassScoreRows(matrix);
        }
      } catch (error) {
        if (active) setTeacherWorkspaceNotice(error?.message || 'Could not load the class score sheet.');
      } finally {
        if (active) setTeacherClassScoresBusy(false);
      }
    })();
    return () => { active = false; };
  }, [profile?.id, section, teacherTermId, teacherTermOptions, teacherRoster]);

  async function loadAcademicData() {
    if (!supabase) return;
    setAcademicBusy(true); setAcademicNotice('');
    const [c, sub, teachers, assignments] = await Promise.all([
      supabase.from('classes').select('id,name,level_order,school_section').order('school_section').order('level_order').order('name'),
      supabase.from('subjects').select('id,name,code,school_section').order('school_section').order('name'),
      supabase.from('profiles').select('id,full_name,email').eq('role','teacher').eq('is_active',true).order('full_name'),
      supabase.from('teacher_assignments').select('id,teacher_id,class_id').is('subject_id', null)
    ]);
    const failed=[c,sub,teachers,assignments].find(x=>x.error);
    if(failed) setAcademicNotice(failed.error.message);
    else {
      setSchoolClasses(c.data||[]); setSchoolSubjects(sub.data||[]);
      setSchoolTeachers(teachers.data||[]); setClassTeacherAssignments(assignments.data||[]);
      const firstClass = c.data?.[0]?.id || '';
      setAssignmentForm(v=>({...v,teacher_id:v.teacher_id||teachers.data?.[0]?.id||'',class_id:v.class_id||firstClass,subject_id:v.subject_id||sub.data?.[0]?.id||''}));
    }
    setAcademicBusy(false);
  }
  useEffect(() => { if(profile?.role==='admin' && section==='classes') loadAcademicData(); }, [profile?.id,section]);

  async function loadEnrollmentData() {
    if (!supabase) return;
    setEnrollmentBusy(true); setEnrollmentNotice('');
    try {
      const [sessions, terms, students, classes, enrollments] = await Promise.all([
        supabase.from('academic_sessions').select('id,name,is_current').order('created_at', { ascending: false }),
        supabase.from('terms').select('id,name,session_id,is_current').order('name'),
        supabase.from('profiles').select('id,full_name,email,admission_number').eq('role','student').eq('is_active',true).order('full_name'),
        supabase.from('classes').select('id,name,school_section').order('school_section').order('name'),
        supabase.from('student_enrollments').select('id,student_id,class_id,session_id')
      ]);
      const failed = [sessions, terms, students, classes, enrollments].find(x => x.error);
      if (failed) throw failed.error;
      setAcademicSessions(sessions.data || []);
      setCurrentSessionSelectionId(current => (sessions.data || []).some(session => session.id === current) ? current : (sessions.data || []).find(session => session.is_current)?.id || '');
      setAcademicTerms(terms.data || []);
      setCurrentTermSelectionId(current => (terms.data || []).some(term => term.id === current) ? current : (terms.data || []).find(term => term.is_current)?.id || '');
      setEnrollableStudents(students.data || []);
      setSchoolClasses(classes.data || []);
      setExistingEnrollments(enrollments.data || []);
      const currentSession = (sessions.data || []).find(x => x.is_current) || (sessions.data || [])[0];
      setEnrollmentForm(v => ({ ...v, session_id: v.session_id || currentSession?.id || '', class_id: v.class_id || (classes.data || [])[0]?.id || '' }));
    } catch (error) {
      setEnrollmentNotice(error?.message || 'Could not load academic sessions and enrolment data.');
    } finally {
      setEnrollmentBusy(false);
    }
  }
  useEffect(() => { if(profile?.role==='admin' && section==='enrolments') loadEnrollmentData(); }, [profile?.id,section]);

  async function createAcademicSession(e) {
    e.preventDefault(); setEnrollmentBusy(true); setEnrollmentNotice('');
    try {
      if (sessionForm.is_current) {
        const { error: clearError } = await supabase.from('academic_sessions').update({is_current:false}).eq('is_current',true);
        if (clearError) throw clearError;
      }
      const { error } = await supabase.from('academic_sessions').insert({name:sessionForm.name.trim(),is_current:sessionForm.is_current});
      if (error) throw error;
      setSessionForm({name:'',is_current:false}); setEnrollmentNotice('Academic session created. First, Second and Third Terms have been created automatically.'); await loadEnrollmentData();
    } catch(error) { setEnrollmentNotice(error.message||'Could not create session.'); }
    finally { setEnrollmentBusy(false); }
  }
  async function setCurrentAcademicSession() {
    const session = academicSessions.find(item => item.id === currentSessionSelectionId);
    if (!session) { setEnrollmentNotice('Select an academic session first.'); return; }
    if (session.is_current) { setEnrollmentNotice(`${session.name} is already the current academic session.`); return; }
    if (!window.confirm(`Make ${session.name} the current academic session? This changes which session students use for current subject selection and other active school activities. Existing records in other sessions will remain intact.`)) return;
    setEnrollmentBusy(true); setEnrollmentNotice('');
    try {
      const { error } = await supabase.rpc('admin_set_current_academic_session', {
        target_session_id: session.id
      });
      if (error) throw error;
      setEnrollmentNotice(`${session.name} is now the current academic session.`);
      await loadEnrollmentData();
    } catch (error) {
      setEnrollmentNotice(error?.message || 'Could not change the current academic session.');
    } finally {
      setEnrollmentBusy(false);
    }
  }

  async function setCurrentAcademicTerm() {
    const term = academicTerms.find(item => item.id === currentTermSelectionId);
    if (!term) { setEnrollmentNotice('Select an academic term first.'); return; }
    setEnrollmentBusy(true); setEnrollmentNotice('');
    try {
      const { error } = await supabase.from('terms').update({ is_current: true }).eq('id', term.id);
      if (error) throw error;
      setEnrollmentNotice(`${term.name} (${academicSessions.find(x => x.id === term.session_id)?.name || 'selected session'}) is now the current term. Previous terms are locked for teacher editing.`);
      await loadEnrollmentData();
    } catch(error) { setEnrollmentNotice(error.message || 'Could not change the current term.'); }
    finally { setEnrollmentBusy(false); }
  }
  async function enrolStudentsInBulk(e) {
    e.preventDefault();
    if (!selectedEnrollmentStudents.length || !enrollmentForm.class_id || !enrollmentForm.session_id) {
      setEnrollmentNotice('Select at least one student, a class and an academic session.');
      return;
    }
    setEnrollmentBusy(true); setEnrollmentNotice('');
    try {
      const alreadyEnrolled = new Set(existingEnrollments.filter(x => x.session_id === enrollmentForm.session_id).map(x => x.student_id));
      const toInsert = selectedEnrollmentStudents.filter(id => !alreadyEnrolled.has(id));
      if (!toInsert.length) {
        setEnrollmentNotice('All selected students are already enrolled for this academic session.');
        return;
      }
      const rows = toInsert.map(student_id => ({
        student_id, class_id: enrollmentForm.class_id, session_id: enrollmentForm.session_id
      }));
      const { error } = await supabase.from('student_enrollments').insert(rows);
      if (error) throw error;
      const skipped = selectedEnrollmentStudents.length - toInsert.length;
      setSelectedEnrollmentStudents([]);
      setEnrollmentNotice(`Successfully enrolled ${toInsert.length} student(s).${skipped ? ` ${skipped} already enrolled and were skipped.` : ''}`);
      await loadEnrollmentData();
    } catch(error) { setEnrollmentNotice(error.message || 'Could not complete bulk enrolment.'); }
    finally { setEnrollmentBusy(false); }
  }

  async function revertStudentEnrollment(enrollment) {
    const student = enrollableStudents.find(item => item.id === enrollment.student_id);
    const className = schoolClasses.find(item => item.id === enrollment.class_id)?.name || 'the selected class';
    const sessionName = academicSessions.find(item => item.id === enrollment.session_id)?.name || 'the selected session';
    const studentName = student?.full_name || 'this student';
    if (!window.confirm(`Revert the enrolment for ${studentName} in ${className} (${sessionName})? The student account and admission number will remain. This action is blocked if academic records or other linked records exist.`)) return;
    setEnrollmentBusy(true);
    setEnrollmentNotice('');
    try {
      const { error } = await supabase.rpc('admin_revert_student_enrollment', {
        target_enrollment_id: enrollment.id
      });
      if (error) throw error;
      setEnrollmentNotice(`The enrolment for ${studentName} in ${className} (${sessionName}) was reverted. The student account remains active.`);
      await loadEnrollmentData();
    } catch (error) {
      setEnrollmentNotice(error?.message || 'Could not revert this enrolment.');
    } finally {
      setEnrollmentBusy(false);
    }
  }

  async function loadAdminResultOptions() {
    if (!supabase) return;
    setAdminResultsBusy(true); setAdminResultsNotice('');
    try {
      const [sessions, terms, classes] = await Promise.all([
        supabase.from('academic_sessions').select('id,name,is_current').order('created_at', { ascending: false }),
        supabase.from('terms').select('id,name,session_id,is_current').order('name'),
        supabase.from('classes').select('id,name,school_section').order('school_section').order('name')
      ]);
      const failed = [sessions, terms, classes].find(x => x.error);
      if (failed) throw failed.error;
      setResultSessions(sessions.data || []); setResultTerms(terms.data || []); setResultClasses(classes.data || []);
      const currentSession = (sessions.data || []).find(x => x.is_current) || (sessions.data || [])[0];
      const sessionId = resultSessionId || currentSession?.id || '';
      const termsForSession = (terms.data || []).filter(x => x.session_id === sessionId);
      setResultSessionId(sessionId);
      setResultTermId(termsForSession.find(x => x.is_current)?.id || termsForSession[0]?.id || '');
      setResultClassId(v => v || (classes.data || [])[0]?.id || '');
    } catch (error) { setAdminResultsNotice(error?.message || 'Could not load result-management options.'); }
    finally { setAdminResultsBusy(false); }
  }



  const normalizeImportText = value => String(value ?? '').trim().toLowerCase().replace(/\\s+/g, ' ');
  const makeScoreImportTemplate = (rows, subjects, classLabel) => {
    const headers = ['Student Name', 'Admission Number'];
    subjects.forEach(subject => headers.push(`${subject.name} - CA`, `${subject.name} - Exam`));
    const data = [headers, ...rows.map(row => {
      const offered = new Set(row.subjects ? row.subjects.map(item => item.subjectId) : (row.offeredSubjectIds || []));
      const values = [row.studentName ?? row.student_name ?? '', row.admissionNumber ?? row.admission_number ?? ''];
      subjects.forEach(subject => {
        const score = row.subjects?.find(item => item.subjectId === subject.id);
        const existing = row.scores?.[subject.id];
        values.push(offered.has(subject.id) ? (score?.ca ?? existing?.ca_score ?? '') : '',
          offered.has(subject.id) ? (score?.exam ?? existing?.exam_score ?? '') : '');
      });
      return values;
    })];
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet(data);
    sheet['!cols'] = [{ wch: 32 }, { wch: 22 }, ...subjects.flatMap(() => [{ wch: 16 }, { wch: 16 }])];
    XLSX.utils.book_append_sheet(workbook, sheet, 'Class Scores');
    XLSX.writeFile(workbook, `Birmenk_${String(classLabel || 'Class').replace(/[^a-z0-9]+/gi, '_')}_All_Subject_Scores.xlsx`);
  };

  async function readScoreImportFile(file, targetRows, subjects) {
    setScoreImportNotice(''); setScoreImportErrors([]); setScoreImportRows([]);
    if (!file) return;
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const raw = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '', raw: false });
      if (!raw.length) throw new Error('The Excel sheet is empty.');
      const keys = Object.keys(raw[0] || {});
      const findKey = candidates => keys.find(key => candidates.includes(normalizeImportText(key)));
      const nameKey = findKey(['student name', 'name', 'full name']);
      const admissionKey = findKey(['admission number', 'admission no', 'admission no.', 'admission_number', 'admission']);
      if (!nameKey || !admissionKey) throw new Error('The sheet must contain Student Name and Admission Number columns.');
      const subjectColumns = subjects.map(subject => ({
        id: subject.id,
        name: subject.name,
        caKey: keys.find(key => normalizeImportText(key) === normalizeImportText(`${subject.name} - CA`)),
        examKey: keys.find(key => normalizeImportText(key) === normalizeImportText(`${subject.name} - Exam`))
      }));
      const missing = subjectColumns.filter(subject => !subject.caKey || !subject.examKey);
      if (missing.length) throw new Error(`Missing CA/Exam columns for: ${missing.map(item => item.name).join(', ')}. Download a fresh class template.`);
      const byAdmission = new Map(targetRows.map(row => [normalizeImportText(row.admissionNumber ?? row.admission_number), row]));
      const parsed = []; const errors = []; const seen = new Set();
      raw.forEach((item, index) => {
        const rowNumber = index + 2;
        const name = String(item[nameKey] ?? '').trim();
        const admission = String(item[admissionKey] ?? '').trim();
        if (!name && !admission) return;
        if (!name || !admission) { errors.push(`Row ${rowNumber}: student name and admission number are required.`); return; }
        const matched = byAdmission.get(normalizeImportText(admission));
        if (!matched) { errors.push(`Row ${rowNumber}: admission number “${admission}” was not found in this class.`); return; }
        const expectedName = matched.studentName ?? matched.student_name ?? '';
        if (normalizeImportText(expectedName) !== normalizeImportText(name)) { errors.push(`Row ${rowNumber}: name does not match admission number ${admission} (expected ${expectedName}).`); return; }
        const enrollmentId = matched.enrollmentId ?? matched.enrollment_id;
        if (seen.has(enrollmentId)) { errors.push(`Row ${rowNumber}: duplicate entry for ${admission}.`); return; }
        seen.add(enrollmentId);
        const offered = new Set(matched.subjects ? matched.subjects.map(subject => subject.subjectId) : (matched.offeredSubjectIds || []));
        const scores = [];
        subjectColumns.forEach(subject => {
          if (!offered.has(subject.id)) return;
          const caText = String(item[subject.caKey] ?? '').trim();
          const examText = String(item[subject.examKey] ?? '').trim();
          if (caText === '' && examText === '') return;
          const ca = caText === '' ? null : Number(caText);
          const exam = examText === '' ? null : Number(examText);
          if (ca !== null && (!Number.isFinite(ca) || ca < 0 || ca > 40)) { errors.push(`Row ${rowNumber}: ${subject.name} CA must be between 0 and 40.`); return; }
          if (exam !== null && (!Number.isFinite(exam) || exam < 0 || exam > 60)) { errors.push(`Row ${rowNumber}: ${subject.name} exam must be between 0 and 60.`); return; }
          scores.push({ subjectId: subject.id, ca, exam });
        });
        if (!scores.length) errors.push(`Row ${rowNumber}: enter at least one score for an offered subject.`);
        else parsed.push({ enrollmentId, studentName: name, admissionNumber: admission, scores });
      });
      setScoreImportRows(parsed); setScoreImportErrors(errors); setScoreImportFileName(file.name);
      const count = parsed.reduce((sum, row) => sum + row.scores.length, 0);
      setScoreImportNotice(errors.length ? 'Correct the flagged rows before importing.' : `${parsed.length} students matched; ${count} subject score entries ready for review.`);
    } catch (error) { setScoreImportNotice(error?.message || 'Could not read this Excel file.'); }
  }

  async function confirmScoreImport(targetRole) {
    const termId = targetRole === 'admin' ? resultTermId : teacherTermId;
    if (!termId || !scoreImportRows.length || scoreImportErrors.length) return;
    if (targetRole === 'teacher' && !teacherTermOptions.find(term => term.id === termId)?.is_current) { setScoreImportNotice('Previous terms are locked for teacher editing.'); return; }
    const targetRows = targetRole === 'admin' ? adminReportRows : teacherClassScoreRows;
    const rowById = new Map(targetRows.map(row => [row.enrollmentId ?? row.enrollment_id, row]));
    const subjectIds = [...new Set(scoreImportRows.flatMap(row => row.scores.map(score => score.subjectId)))];
    if (targetRole === 'admin' && scoreImportRows.some(item => rowById.get(item.enrollmentId)?.reportStatus === 'published')) {
      setScoreImportNotice('This class has published reports. Reopen results before importing corrections.'); return;
    }
    const studentIds = scoreImportRows.map(row => row.enrollmentId);
    if (!window.confirm(`Import scores for ${scoreImportRows.length} students across ${subjectIds.length} subjects? Blank cells will leave existing scores unchanged. Existing entered scores may be replaced. Results will remain unpublished.`)) return;
    setScoreImportBusy(true); setScoreImportNotice('');
    try {
      const { data: existing, error: readError } = await supabase.from('results').select('enrollment_id,subject_id,ca_score,exam_score').eq('term_id', termId).in('enrollment_id', studentIds).in('subject_id', subjectIds);
      if (readError) throw readError;
      const existingMap = new Map((existing || []).map(row => [row.enrollment_id + ':' + row.subject_id, row]));
      const records = scoreImportRows.flatMap(item => item.scores.map(score => {
        const old = existingMap.get(item.enrollmentId + ':' + score.subjectId);
        return { enrollment_id:item.enrollmentId, subject_id:score.subjectId, term_id:termId,
          ca_score:score.ca ?? old?.ca_score ?? null, exam_score:score.exam ?? old?.exam_score ?? null,
          entered_by:profile.id, status:'draft' };
      }));
      const { error } = await supabase.from('results').upsert(records, { onConflict:'enrollment_id,subject_id,term_id' });
      if (error) throw error;
      setScoreImportNotice(`Successfully imported ${records.length} subject score entries for ${scoreImportRows.length} students. Results have not been published.`);
      setScoreImportRows([]); setScoreImportErrors([]); setScoreImportFileName('');
      if (targetRole === 'admin') await loadAdminResults();
      else setTeacherRoster(rows => [...rows]);
    } catch (error) { setScoreImportNotice(error?.message || 'Score import failed.'); }
    finally { setScoreImportBusy(false); }
  }

  async function loadAdminResults() {
    if (!supabase || !resultSessionId || !resultTermId || !resultClassId) { setAdminReportRows([]); return; }
    setAdminResultsBusy(true); setAdminResultsNotice('');
    try {
      const { data: enrollments, error: enrollmentError } = await supabase.from('student_enrollments')
        .select('id,student_id,class_id,session_id').eq('session_id', resultSessionId).eq('class_id', resultClassId);
      if (enrollmentError) throw enrollmentError;
      const enrollmentList = enrollments || [];
      if (!enrollmentList.length) { setAdminReportRows([]); return; }
      const enrollmentIds = enrollmentList.map(x => x.id);
      const studentIds = [...new Set(enrollmentList.map(x => x.student_id))];
      const [students, subjects, selectedSubjects, results, reports, classSubjects] = await Promise.all([
        supabase.from('profiles').select('id,full_name,admission_number').in('id', studentIds),
        supabase.from('subjects').select('id,name,school_section').order('name'),
        supabase.from('enrollment_subjects').select('enrollment_id,subject_id').in('enrollment_id', enrollmentIds),
        supabase.from('results').select('id,enrollment_id,subject_id,ca_score,exam_score,total_score,teacher_comment,status,published_at').eq('term_id', resultTermId).in('enrollment_id', enrollmentIds),
        supabase.from('student_term_reports').select('id,enrollment_id,term_id,principal_remark,psychomotor_scores,affective_scores,teacher_remark,teacher_id,status,published_at').eq('term_id', resultTermId).in('enrollment_id', enrollmentIds),
        supabase.from('class_subjects').select('class_id,subject_id').eq('class_id', resultClassId)
      ]);
      const failed = [students, subjects, selectedSubjects, results, reports, classSubjects].find(x => x.error);
      if (failed) throw failed.error;
      const studentMap = new Map((students.data || []).map(x => [x.id, x]));
      const subjectMap = new Map((subjects.data || []).map(x => [x.id, x]));
      const resultMap = new Map((results.data || []).map(x => [x.enrollment_id + ':' + x.subject_id, x]));
      const reportMap = new Map((reports.data || []).map(x => [x.enrollment_id, x]));
      const selectedMap = new Map();
      (selectedSubjects.data || []).forEach(x => {
        if (!selectedMap.has(x.enrollment_id)) selectedMap.set(x.enrollment_id, []);
        selectedMap.get(x.enrollment_id).push(x.subject_id);
      });
      const chosenClass = resultClasses.find(x => x.id === resultClassId);
      const classSubjectIds = new Set((classSubjects.data || []).map(x => x.subject_id));
       const sectionSubjects = (subjects.data || []).filter(x => classSubjectIds.has(x.id));
      const loadedRows = enrollmentList.map(enrollment => {
        const student = studentMap.get(enrollment.student_id) || {};
        const applicable = chosenClass?.school_section === 'senior'
          ? (selectedMap.get(enrollment.id) || []).map(id => subjectMap.get(id)).filter(Boolean)
          : sectionSubjects;
        const report = reportMap.get(enrollment.id);
        return {
          enrollmentId: enrollment.id, studentName: student.full_name || 'Student',
          admissionNumber: student.admission_number || '', reportStatus: report?.status || 'draft',
          principalRemark: report?.principal_remark || '',
          psychomotorScores: report?.psychomotor_scores || {}, affectiveScores: report?.affective_scores || {},
          teacherRemark: report?.teacher_remark || '', teacherId: report?.teacher_id || '',
          subjects: applicable.map(subject => {
            const saved = resultMap.get(enrollment.id + ':' + subject.id);
            return { subjectId: subject.id, subjectName: subject.name, ca: saved?.ca_score ?? '',
              exam: saved?.exam_score ?? '', status: saved?.status || 'draft' };
          })
        };
      });
      // Rank students by their average across all applicable subjects. Incomplete
      // reports remain Pending and are excluded until every CA and exam is entered.
      const rankedRows = loadedRows
        .filter(row => row.subjects.length > 0 && row.subjects.every(subject =>
          subject.ca !== '' && subject.ca !== null && subject.exam !== '' && subject.exam !== null
        ))
        .map(row => ({
          enrollmentId: row.enrollmentId,
          average: row.subjects.reduce((sum, subject) => sum + Number(subject.ca) + Number(subject.exam), 0) / row.subjects.length
        }))
        .sort((a, b) => b.average - a.average);
      const positionByEnrollment = new Map();
      let previousAverage = null;
      let currentPosition = 0;
      rankedRows.forEach((item, index) => {
        currentPosition = previousAverage !== null && item.average === previousAverage ? currentPosition : index + 1;
        positionByEnrollment.set(item.enrollmentId, currentPosition);
        previousAverage = item.average;
      });
      setAdminReportRows(loadedRows.map(row => {
        const complete = row.subjects.length > 0 && row.subjects.every(subject => subject.ca !== '' && subject.ca != null && subject.exam !== '' && subject.exam != null);
        const overallPercentage = complete ? row.subjects.reduce((sum, subject) => sum + Number(subject.ca) + Number(subject.exam), 0) / row.subjects.length : null;
        return { ...row, overallPercentage, classPosition: positionByEnrollment.get(row.enrollmentId) || null };
      }).sort((a,b) => a.studentName.localeCompare(b.studentName)));
    } catch (error) { setAdminResultsNotice(error?.message || 'Could not load this class result list.'); }
    finally { setAdminResultsBusy(false); }
  }

  useEffect(() => {
    if (profile?.role === 'admin' && section === 'results') loadAdminResultOptions();
  }, [profile?.id, section]);

  useEffect(() => {
    if (profile?.role === 'admin' && section === 'results' && resultSessionId && resultTermId && resultClassId) loadAdminResults();
  }, [profile?.id, section, resultSessionId, resultTermId, resultClassId, resultClasses.length]);

  async function loadResultCodeOptions() {
    if (!supabase) return;
    setCodesBusy(true); setCodesNotice('');
    const [sessions, terms] = await Promise.all([
      supabase.from('academic_sessions').select('id,name,is_current').order('created_at', { ascending: false }),
      supabase.from('terms').select('id,name,session_id,is_current').order('name')
    ]);
    const failed = [sessions, terms].find(x => x.error);
    if (failed) setCodesNotice(failed.error.message);
    else {
      setCodeSessions(sessions.data || []);
      setCodeTerms(terms.data || []);
      const currentSession = (sessions.data || []).find(x => x.is_current) || (sessions.data || [])[0];
      const sessionTerms = (terms.data || []).filter(x => x.session_id === currentSession?.id);
      setCodeTermId(current => current || sessionTerms.find(x => x.is_current)?.id || sessionTerms[0]?.id || '');
    }
    setCodesBusy(false);
  }

  useEffect(() => {
    if (profile?.role === 'admin' && section === 'codes') {
      setGeneratedCodes([]);
      loadResultCodeOptions();
    }
  }, [profile?.id, section]);

  async function generateResultAccessCodes() {
    if (!codeTermId) { setCodesNotice('Select a term first.'); return; }
    const selectedTerm = codeTerms.find(x => x.id === codeTermId);
    if (!window.confirm('Generate or regenerate result access codes for every active student enrolled in this term? Any previously issued code for this term will stop working.')) return;
    setCodesBusy(true); setCodesNotice('');
    setGeneratedCodes([]);
    try {
      const { data, error } = await supabase.rpc('admin_generate_term_result_codes', { target_term_id: codeTermId });
      if (error) throw error;
      setGeneratedCodes(data || []);
      setCodesNotice((data || []).length
        ? 'Codes generated for ' + data.length + ' enrolled student(s) in ' + (selectedTerm?.name || 'the selected term') + '. Save or distribute these codes now; they are shown only in this generated result.'
        : 'No active students are enrolled in this term’s academic session.');
    } catch (error) {
      setCodesNotice(error?.message || 'Could not generate result access codes.');
    } finally { setCodesBusy(false); }
  }

  function printGeneratedCodesPdf() {
    if (!generatedCodes.length) return;
    const selectedTerm = codeTerms.find(term => term.id === codeTermId);
    const session = codeSessions.find(item => item.id === selectedTerm?.session_id);
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
    const rows = generatedCodes.map((item, index) =>
      '<tr><td>' + (index + 1) + '</td><td>' + escapeHtml(item.student_name) +
      '</td><td>' + escapeHtml(item.access_code) + '</td></tr>'
    ).join('');
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      setCodesNotice('Your browser blocked the PDF window. Allow pop-ups for this site and try again.');
      return;
    }
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Student Result Access Codes</title>
      <style>
        body{font-family:Arial,sans-serif;padding:28px;color:#172033}
        .school-crest{display:block;width:58px;height:58px;object-fit:contain;margin:0 auto 8px}\n        h1{font-size:20px;margin:0 0 8px;text-align:center}
        .meta{text-align:center;margin:0 0 22px;color:#4b5563;font-size:12px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th,td{border:1px solid #cbd5e1;padding:9px;text-align:left}
        th{background:#f1f5f9}
        td:first-child,th:first-child{width:48px;text-align:center}
        td:last-child{font-family:monospace;font-weight:bold;letter-spacing:1px}
        .foot{margin-top:18px;font-size:10px;color:#64748b}
        @media print{body{padding:0}@page{size:A4;margin:16mm}}
      </style></head><body>
      <h1>BIRMENK SCHOOLS</h1>
      <p class="meta">STUDENT RESULT ACCESS CODES<br>${escapeHtml(session?.name || '')} · ${escapeHtml(selectedTerm?.name || '')}</p>
      <table><thead><tr><th>S/N</th><th>Student Name</th><th>Access Code</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="foot">Keep these codes confidential. Each code unlocks the corresponding student's published examination results for this term.</p>
      <script>window.onload=function(){window.focus();window.print();};</script>
      </body></html>`);
    printWindow.document.close();
  }

  function updateAdminScore(enrollmentId, subjectId, field, value) {
    setAdminReportRows(rows => rows.map(row => row.enrollmentId !== enrollmentId ? row : ({
      ...row, subjects: row.subjects.map(subject => subject.subjectId !== subjectId ? subject : { ...subject, [field]: value })
    })));
  }

  async function saveAdminStudentReport(row) {
    if (row.reportStatus === 'published') {
      setAdminResultsNotice('This class is already published. Reopen the class results before making corrections.');
      return;
    }
    setReportSavingId(row.enrollmentId); setAdminResultsNotice('');
    try {
      const scoreRows = row.subjects.map(subject => {
        const ca = subject.ca === '' ? null : Number(subject.ca);
        const exam = subject.exam === '' ? null : Number(subject.exam);
        if (ca !== null && (!Number.isFinite(ca) || ca < 0 || ca > 40)) throw new Error('CA scores must be between 0 and 40.');
        if (exam !== null && (!Number.isFinite(exam) || exam < 0 || exam > 60)) throw new Error('Exam scores must be between 0 and 60.');
        return { enrollment_id: row.enrollmentId, subject_id: subject.subjectId, term_id: resultTermId,
          ca_score: ca, exam_score: exam, entered_by: profile.id, status: subject.status || 'draft' };
      });
      if (scoreRows.length) {
        const { error } = await supabase.from('results').upsert(scoreRows, { onConflict: 'enrollment_id,subject_id,term_id' });
        if (error) throw error;
      }
      const { error: remarkError } = await supabase.from('student_term_reports').upsert({
        enrollment_id: row.enrollmentId, term_id: resultTermId, principal_remark: row.principalRemark || '',
        psychomotor_scores: row.psychomotorScores || {}, affective_scores: row.affectiveScores || {},
        teacher_remark: row.teacherRemark || '', teacher_id: row.teacherId || null,
        status: row.reportStatus || 'draft', updated_by: profile.id, updated_at: new Date().toISOString()
      }, { onConflict: 'enrollment_id,term_id' });
      if (remarkError) throw remarkError;
      setAdminResultsNotice("Saved marks and report-card assessments for " + row.studentName + ".");
      await loadAdminResults();
    } catch (error) { setAdminResultsNotice(error?.message || 'Could not save this report.'); }
    finally { setReportSavingId(''); }
  }

  async function publishAdminClassResults() {
    if (!resultClassId || !resultTermId || !adminReportRows.length) return;
    const confirmed = window.confirm(`Publish results for all ${adminReportRows.length} students in this class? Students will be able to view their published results.`);
    if (!confirmed) return;
    setAdminResultsBusy(true); setAdminResultsNotice('Checking and publishing the whole class…');
    try {
      const { data, error } = await supabase.rpc('admin_publish_class_term_reports', {
        target_class_id: resultClassId, target_term_id: resultTermId
      });
      if (error) throw error;
      setAdminResultsNotice(`Successfully published results for all ${data} students in this class.`);
      setAdminSelectedEnrollmentId('');
      await loadAdminResults();
    } catch (error) {
      setAdminResultsNotice(error?.message || 'Class publishing failed. No results were published; check incomplete reports and try again.');
    } finally { setAdminResultsBusy(false); }
  }

  async function reopenAdminClassResults() {
    if (!resultClassId || !resultTermId) return;
    const confirmed = window.confirm('Reopen results for this entire class? Results will be hidden from students until you publish the class again.');
    if (!confirmed) return;
    setAdminResultsBusy(true); setAdminResultsNotice('Reopening class results…');
    try {
      const { data, error } = await supabase.rpc('admin_unpublish_class_term_reports', {
        target_class_id: resultClassId, target_term_id: resultTermId
      });
      if (error) throw error;
      setAdminResultsNotice('Class results have been reopened. Students can no longer view these results until you publish the class again.');
      setAdminSelectedEnrollmentId('');
      await loadAdminResults();
    } catch (error) {
      setAdminResultsNotice(error?.message || 'Could not reopen class results.');
    } finally { setAdminResultsBusy(false); }
  }

  async function publishAdminStudentReport(row) {
    const incomplete = row.subjects.filter(subject => subject.ca === '' || subject.ca === null || subject.exam === '' || subject.exam === null);
    if (incomplete.length) {
      setAdminResultsNotice('Cannot publish yet. Enter both CA and exam scores for every subject. ' + incomplete.length + ' subject(s) still need scores.');
      return;
    }
    if (row.reportStatus === 'published') {
      setAdminResultsNotice('This report has already been published.');
      return;
    }
    setReportSavingId(row.enrollmentId); setAdminResultsNotice('Publishing report for ' + row.studentName + '…');
    try {
      const { error } = await supabase.rpc('admin_publish_student_term_report', {
        target_enrollment_id: row.enrollmentId, target_term_id: resultTermId
      });
      if (error) throw error;
      setAdminResultsNotice('Report published successfully for ' + row.studentName + '.');
      await loadAdminResults();
    } catch (error) {
      setAdminResultsNotice('Publishing failed: ' + (error?.message || 'Please try again.'));
    } finally { setReportSavingId(''); }
  }

  async function loadSeniorSubjectCorrections() {
    setSeniorCorrectionBusy(true);
    setSeniorCorrectionNotice('');
    try {
      const [studentsResult, subjectsResult] = await Promise.all([
        supabase.rpc('admin_get_senior_subject_correction_students'),
        supabase.from('subjects').select('id,name').eq('school_section', 'senior').order('name')
      ]);
      if (studentsResult.error) throw studentsResult.error;
      if (subjectsResult.error) throw subjectsResult.error;
      const rows = studentsResult.data || [];
      setSeniorCorrectionRows(rows);
      setSeniorCorrectionSubjects(subjectsResult.data || []);
      setSeniorCorrectionDepartments(Object.fromEntries(
        rows.map(row => [row.enrollment_id, row.department || ''])
      ));
      const availableSubjects = subjectsResult.data || [];
      setSeniorCorrectionSelections(Object.fromEntries(
        rows.map(row => {
          const compulsoryIds = getCompulsorySeniorSubjectIds(availableSubjects, row.department);
          return [row.enrollment_id, [...new Set([...(row.selected_subject_ids || []), ...compulsoryIds])]];
        })
      ));
    } catch (error) {
      setSeniorCorrectionNotice(error?.message || 'Could not load senior subject selections.');
    } finally {
      setSeniorCorrectionBusy(false);
    }
  }

  useEffect(() => {
    if (profile?.role === 'admin' && section === 'senior-subjects') loadSeniorSubjectCorrections();
  }, [profile?.id, section]);

  async function correctSeniorStudentDepartment(row) {
    const nextDepartment = seniorCorrectionDepartments[row.enrollment_id];
    if (!nextDepartment || !['science', 'arts', 'commercial'].includes(nextDepartment)) {
      setSeniorCorrectionNotice('Choose a valid department first.');
      return;
    }
    if (nextDepartment === row.department) {
      setSeniorCorrectionNotice('This student is already in that department.');
      return;
    }
    const label = seniorDepartments.find(item => item.value === nextDepartment)?.label || nextDepartment;
    if (!window.confirm(`Correct ${row.student_name}'s department from ${row.department || 'not set'} to ${label}? Existing results will be retained. Subjects required by the new department will be added, compatible electives will be preserved, and old department-only subjects will be removed only when they have no recorded results.`)) return;
    setSeniorCorrectionBusy(true);
    setSeniorCorrectionNotice('');
    try {
      const { error } = await supabase.rpc('admin_correct_senior_student_department', {
        target_enrollment_id: row.enrollment_id,
        target_department: nextDepartment
      });
      if (error) throw error;
      setSeniorCorrectionNotice(`Department corrected for ${row.student_name}. Existing result records were retained.`);
      await loadSeniorSubjectCorrections();
    } catch (error) {
      setSeniorCorrectionNotice(error?.message || 'Could not correct this student’s department.');
    } finally {
      setSeniorCorrectionBusy(false);
    }
  }

  async function saveSeniorStudentSubjects(row) {
    const department = seniorCorrectionDepartments[row.enrollment_id] || row.department;
    if (!department) {
      setSeniorCorrectionNotice('Choose and save the student’s department before editing subjects.');
      return;
    }
    if (department !== row.department) {
      setSeniorCorrectionNotice('Save the department correction first. The compulsory subjects will then update automatically.');
      return;
    }
    const compulsoryIds = getCompulsorySeniorSubjectIds(seniorCorrectionSubjects, department);
    const selectedIds = [...new Set([...(seniorCorrectionSelections[row.enrollment_id] || []), ...compulsoryIds])];
    if (!selectedIds.length) {
      setSeniorCorrectionNotice('Select at least one subject for this student.');
      return;
    }
    const currentIds = row.selected_subject_ids || [];
    if (selectedIds.length === currentIds.length && selectedIds.every(id => currentIds.includes(id))) {
      setSeniorCorrectionNotice('No subject changes to save for this student.');
      return;
    }
    const removedNames = currentIds.filter(id => !selectedIds.includes(id))
      .map(id => seniorCorrectionSubjects.find(subject => subject.id === id)?.name || 'an existing subject');
    const warning = removedNames.length
      ? ` Removed subjects with existing result records cannot be deleted; the save will be rejected if any are in use.`
      : '';
    if (!window.confirm(`Save the subject selection for ${row.student_name}?${warning}`)) return;
    setSeniorCorrectionBusy(true);
    setSeniorCorrectionNotice('');
    try {
      const { error } = await supabase.rpc('admin_correct_senior_student_subjects', {
        target_enrollment_id: row.enrollment_id,
        target_subject_ids: selectedIds
      });
      if (error) throw error;
      setSeniorCorrectionNotice(`Subjects updated successfully for ${row.student_name}. Existing result records were protected.`);
      await loadSeniorSubjectCorrections();
    } catch (error) {
      setSeniorCorrectionNotice(error?.message || 'Could not update this student’s subjects.');
    } finally {
      setSeniorCorrectionBusy(false);
    }
  }

  async function addSchoolClass(e) {
    e?.preventDefault?.();
    const name = newClassName.trim();
    if (!name) { setAcademicNotice('Enter a class name first.'); return; }
    if (!supabase) { setAcademicNotice('Database connection is not ready. Please refresh the page.'); return; }
    setAcademicBusy(true); setAcademicNotice('Saving class...');
    try {
      const { error } = await supabase.from('classes').insert({ name, school_section: newClassSection });
      if (error) throw error;
      setNewClassName('');
      setAcademicNotice('Class added successfully.');
      await loadAcademicData();
    } catch (error) {
      setAcademicNotice(error?.message || 'Could not add this class. Please try again.');
    } finally {
      setAcademicBusy(false);
    }
  }
  async function removeSchoolClass(schoolClass) {
    setAcademicNotice('');
    setAcademicBusy(true);
    try {
      const { count, error: countError } = await supabase
        .from('student_enrollments').select('id', { count: 'exact', head: true }).eq('class_id', schoolClass.id);
      if (countError) throw countError;
      if (count > 0) {
        setAcademicNotice(`Cannot remove ${schoolClass.name}: ${count} student enrolment record(s) use this class. Keep it for school history.`);
        return;
      }
      const { error } = await supabase.from('classes').delete().eq('id', schoolClass.id);
      if (error) throw error;
      setAcademicNotice(`${schoolClass.name} removed.`);
      await loadAcademicData();
    } catch (error) {
      setAcademicNotice(error?.message || 'Could not remove this class.');
    } finally { setAcademicBusy(false); }
  }

  async function addSchoolSubject(e) {
    e?.preventDefault?.();
    const name = newSubjectName.trim();
    if (!name) { setAcademicNotice('Enter a subject name first.'); return; }
    if (!supabase) { setAcademicNotice('Database connection is not ready. Please refresh the page.'); return; }
    setAcademicBusy(true); setAcademicNotice('Saving subject...');
    try {
      const { data: subject, error } = await supabase.from('subjects')
        .insert({ name, school_section: newSubjectSection })
        .select('id')
        .single();
      if (error) throw error;
      setNewSubjectName('');
      setAcademicNotice('Subject added successfully.');
      await loadAcademicData();
    } catch (error) {
      setAcademicNotice(error?.message || 'Could not add this subject. Please try again.');
    } finally {
      setAcademicBusy(false);
    }
  }

  async function removeSchoolSubject(subject) {
    const confirmed = window.confirm(`Remove ${subject.name}? This will also remove its class links and teacher assignments. Subjects already used in results cannot be removed.`);
    if (!confirmed) return;
    setAcademicBusy(true);
    setAcademicNotice(`Removing ${subject.name}...`);
    try {
      const { error } = await supabase.from('subjects').delete().eq('id', subject.id);
      if (error) throw error;
      setAcademicNotice(`${subject.name} removed successfully.`);
      await loadAcademicData();
    } catch (error) {
      setAcademicNotice(error?.message?.includes('foreign key') || error?.code === '23503'
        ? 'This subject is already used in student results, so it cannot be removed. Keep it for the existing report cards.'
        : error?.message || 'Could not remove this subject. Please try again.');
    } finally {
      setAcademicBusy(false);
    }
  }

  async function assignTeacherToClass(e) {
    e.preventDefault();
    setAcademicNotice('');
    if (!assignmentForm.teacher_id || !assignmentForm.class_id) {
      setAcademicNotice('Choose both a teacher and a class.');
      return;
    }
    setAcademicBusy(true);
    try {
      const { data: existing, error: lookupError } = await supabase
        .from('teacher_assignments')
        .select('id')
        .eq('class_id', assignmentForm.class_id)
        .is('subject_id', null);
      if (lookupError) throw lookupError;
      if (existing?.length) {
        setAcademicNotice('This class already has a class teacher assigned. Remove or change that assignment before adding another.');
        return;
      }
      const { error } = await supabase.from('teacher_assignments').insert({
        teacher_id: assignmentForm.teacher_id,
        class_id: assignmentForm.class_id,
        subject_id: null
      });
      if (error) throw error;
      setAcademicNotice('Class teacher assigned. They can enter scores for every subject in this class.');
      await loadAcademicData();
    } catch (error) {
      setAcademicNotice(error?.message || 'Could not assign this class teacher.');
    } finally {
      setAcademicBusy(false);
    }
  }


  async function unassignClassTeacher(assignment) {
    const teacher = schoolTeachers.find(x => x.id === assignment.teacher_id);
    const schoolClass = schoolClasses.find(x => x.id === assignment.class_id);
    if (!window.confirm(`Unassign ${teacher?.full_name || 'this teacher'} from ${schoolClass?.name || 'this class'}? Existing results and reports will be kept.`)) return;
    setAcademicBusy(true); setAcademicNotice('');
    try {
      const { error } = await supabase.from('teacher_assignments').delete().eq('id', assignment.id);
      if (error) throw error;
      setAcademicNotice('Class teacher unassigned. Existing school records were kept.');
      await loadAcademicData();
    } catch (error) {
      setAcademicNotice(error?.message || 'Could not unassign this teacher.');
    } finally { setAcademicBusy(false); }
  }

  async function deactivateSchoolUser(user) {
    const confirmed = window.confirm(`Deactivate ${user.full_name || user.email || 'this account'}? They will no longer be able to use the school portal. Their academic records will be kept.`);
    if (!confirmed) return;

    setUserNotice('');
    setUserBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionError || !accessToken) {
        setUserNotice('Your admin session has expired. Sign out and sign in again.');
        return;
      }

      const { data, error } = await supabase.functions.invoke('admin-deactivate-user', {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: { user_id: user.id },
      });

      if (error || data?.error) {
        const detail = error?.context?.message || error?.message || data?.error;
        setUserNotice(`Could not deactivate account: ${detail || 'Unknown error'}`);
        return;
      }

      setUserNotice(`Account deactivated: ${data.full_name || user.email}.`);
      await loadUsers();
    } catch (error) {
      setUserNotice(`Could not reach the account service: ${error?.message || 'Network error'}`);
    } finally {
      setUserBusy(false);
    }
  }

  async function reactivateSchoolUser(user) {
    const confirmed = window.confirm(`Reactivate ${user.full_name || user.email || 'this account'}? They will be able to sign in to the school portal again.`);
    if (!confirmed) return;

    setUserNotice('');
    setUserBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionError || !accessToken) {
        setUserNotice('Your admin session has expired. Sign out and sign in again.');
        return;
      }

      const { data, error } = await supabase.functions.invoke('admin-reactivate-user', {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: { user_id: user.id },
      });

      if (error || data?.error) {
        const detail = error?.context?.message || error?.message || data?.error;
        setUserNotice(`Could not reactivate account: ${detail || 'Unknown error'}`);
        return;
      }

      setUserNotice(`Account reactivated: ${data.full_name || user.email}.`);
      await loadUsers();
    } catch (error) {
      setUserNotice(`Could not reach the account service: ${error?.message || 'Network error'}`);
    } finally {
      setUserBusy(false);
    }
  }

  async function createSchoolUser(event) {
    event.preventDefault();
    setUserNotice('');
    if (!supabase) {
      setUserNotice('Supabase is not configured. Check the Vercel environment variables.');
      return;
    }

    setUserBusy(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionError || !accessToken) {
        setUserNotice('Your admin session has expired. Sign out, sign in again, and retry.');
        return;
      }

      const { data, error } = await supabase.functions.invoke('admin-create-user', {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: {
          full_name: userForm.full_name.trim(),
          email: userForm.email.trim(),
          password: userForm.role === 'student' ? '' : userForm.password,
          role: userForm.role,
        },
      });

      if (error || data?.error) {
        console.error('admin-create-user failed:', error, data);
        const detail = error?.context?.message || error?.message || data?.error;
        setUserNotice(`Account request failed: ${detail || 'Unknown error'}. Check the browser connection and try again.`);
        return;
      }

      const accountDetails = [
        data.admission_number ? `Admission number: ${data.admission_number}` : '',
        data.staff_number ? `Staff number: ${data.staff_number}` : '',
        data.temporary_password ? `Temporary password: ${data.temporary_password}` : ''
      ].filter(Boolean).join(' · ');
      setUserNotice(`Account created for ${data.full_name}.${accountDetails ? ` ${accountDetails}` : ''}`);
      setUserForm({ full_name: '', email: '', password: '', role: 'student', admission_number: '', staff_number: '' });
      await loadUsers();
    } catch (error) {
      console.error('admin-create-user request error:', error);
      setUserNotice(`Could not reach the account service: ${error?.message || 'Network or browser connection error'}.`);
    } finally {
      setUserBusy(false);
    }
  }

  if (checkingSession) return <main className="login-page"><div className="login-card"><p>Checking your secure session…</p></div></main>;

  if (profile) {
    const isAdmin = profile.role === 'admin';
    const isStudent = profile.role === 'student';
    const selectedTeacherTerm = teacherTermOptions.find(term => term.id === teacherTermId);
    const teacherCanEditTerm = selectedTeacherTerm?.is_current === true;
    const displayName = profile.full_name?.trim() || profile.email?.split('@')[0] || 'User';
    const activeSection = adminSections.find(item => item.id === section);
    return (
      <main className="portal-page">
        <header className="portal-header">
          <img className="school-logo portal-school-logo" src="/birmenk-logo.PNG" alt="BIRMENK Schools logo" />
          <div className="brand-copy"><span className="brand-name">BIRMENK SCHOOLS</span><span className="brand-subtitle">RESULTS PORTAL</span></div>
          <button className="signout-button" onClick={handleSignOut}><LogOut size={16} /> Sign out</button>
        </header>
        <section className="portal-content">
          {section === 'home' ? <>
            <span className="portal-kicker">{isAdmin ? 'ADMINISTRATOR' : profile.role.toUpperCase()} PORTAL</span>
            <h1>Welcome, {displayName}.</h1>
            <p className="portal-intro">{isAdmin ? 'Your school administration workspace is ready.' : isStudent ? 'Your academic progress and school updates, all in one place.' : 'Your class-teacher workspace is ready.'}</p>
            {isStudent ? <>
              <div className="student-welcome-panel">
                <div><span className="student-panel-label">STUDENT ACCOUNT</span><h2>{displayName}</h2><p>{profile.admission_number || 'Admission number not added'}</p></div>
                <div className="student-panel-mark"><img src="/birmenk-logo.PNG" alt="BIRMENK Schools crest" /></div>
              </div>
              <div className="student-quick-stats">
                <article><span>Class</span><strong>{studentEnrollment?.class_name || '—'}</strong></article>
                <article><span>Academic session</span><strong>{studentEnrollment?.session_name || '—'}</strong></article>
                <article><span>Published subjects</span><strong>{studentCaResults.length}</strong></article>
              </div>
              <div className="portal-grid student-portal-grid">
                {[{id:'results',icon:ClipboardList,title:'My Results',description:'View published CA scores and unlock examination results.'},{id:'subjects',icon:BookOpen,title:'My Subjects',description:'See the subjects included in your published results.'},{id:'profile',icon:Users,title:'My Profile',description:'View your student account information.'}].map(({id,icon:Icon,title,description})=><button className="portal-tile portal-tile-button" key={id} onClick={()=>setSection(id)}><span className="tile-icon"><Icon size={21}/></span><h2>{title}</h2><p>{description}</p><span className="tile-status">Open section <ArrowRight size={13}/></span></button>)}
              </div>
              <div className="admin-panel student-announcements"><h2>School announcements</h2>{studentAnnouncements.length ? studentAnnouncements.map(item=><article key={item.id}><strong>{item.title}</strong><p>{item.body}</p></article>) : <p className="empty-state">There are no new announcements.</p>}</div>
            </> : <div className="portal-grid">
              {(isAdmin ? adminSections : [
                { id: 'results', icon: ClipboardList, title: 'Prepare Report Cards', description: 'Select a student, enter subject scores and complete their term report card.' },
              ]).map(({ id, icon: Icon, title, description }) => (
                <button className="portal-tile portal-tile-button" key={id} onClick={() => setSection(id)}>
                  <span className="tile-icon"><Icon size={21} /></span>
                  <h2>{title}</h2><p>{description}</p>
                  <span className="tile-status">Open section <ArrowRight size={13} /></span>
                </button>
              ))}
            </div>}
            {!isStudent && <p className="portal-note"><ShieldCheck size={16} /> Signed in securely through Supabase.</p>}
          </> : isStudent ? <>
            {(!studentEnrollment || studentEnrollment.school_section !== 'senior' || studentSubjectSelectionSaved) && <button className="back-button" onClick={() => setSection('home')}><ArrowLeft size={17}/> Back to dashboard</button>}
            <span className="portal-kicker">STUDENT PORTAL</span>
            <h1>{section === 'results' ? 'My Results' : section === 'subjects' ? 'My Subjects' : 'My Profile'}</h1>
            {section === 'results' ? <>
              <div className="admin-panel">
                <label className="teacher-student-picker">Academic term<select value={studentTermId} onChange={e=>setStudentTermId(e.target.value)}><option value="">Select term</option>{studentTermOptions.map(term=><option key={term.id} value={term.id}>{term.name}{term.is_current?' · Current':''}</option>)}</select></label>
                {studentPortalBusy ? <p className="empty-state">Loading results…</p> : <>
                  <h2>Term report card & subject results</h2>
                  {studentPerformanceSummary && <div className="student-performance-summary"><h3>Overall performance</h3><div className="student-attendance-grid"><article><span>Total score</span><strong>{studentPerformanceSummary.is_complete ? Number(studentPerformanceSummary.total_score).toFixed(1) : 'Pending'}</strong></article><article><span>Overall average</span><strong>{studentPerformanceSummary.is_complete ? Number(studentPerformanceSummary.average_score).toFixed(2) + '%' : 'Pending'}</strong></article><article><span>Class position</span><strong>{studentPerformanceSummary.is_complete ? studentPerformanceSummary.class_position : 'Pending'}</strong></article></div><p><strong>Principal's remark:</strong> {getPrincipalRemark(studentPerformanceSummary.is_complete ? studentPerformanceSummary.average_score : null)}</p></div>}{studentCaResults.length ? <div className="results-roster-table"><table><thead><tr><th>Subject</th><th>CA / 40</th><th>Exam / 60</th><th>Total / 100</th><th>Grade</th></tr></thead><tbody>{studentCaResults.map(row=>{const unlocked=studentUnlockedResults.find(x=>x.subject_id===row.subject_id);const total=studentResultsUnlocked?unlocked?.total_score:null;return <tr key={row.result_id}><td>{row.subject_name}</td><td>{row.ca_score ?? '—'}</td><td>{studentResultsUnlocked?(unlocked?.exam_score ?? '—'):'Locked'}</td><td>{studentResultsUnlocked?(total ?? '—'):'Locked'}</td><td>{studentResultsUnlocked?getAutomaticGrade(total):'Locked'}</td></tr>})}</tbody></table></div> : <p className="empty-state">No published results are available for this term yet.</p>}
                  {!studentResultsUnlocked && studentTermId && <div className="student-code-unlock"><h3>Result access code</h3><p>Enter the code issued to you by the school to unlock your examination scores and totals for this term. You can enter it here even if your CA scores have not appeared yet.</p><label>Term result access code<input value={studentAccessCode} onChange={e=>setStudentAccessCode(e.target.value.toUpperCase())} placeholder="Enter your access code" autoComplete="off"/></label><button className="submit-button" type="button" disabled={studentPortalBusy} onClick={unlockStudentResults}>Unlock results</button></div>}
                  {!studentReportCard && <p className="empty-state">Your report card has not been published for this term yet. Once the school publishes it, your attendance, assessments and teachers’ remarks will appear here.</p>}{studentReportCard && <div className="student-report-details"><h2>Published report card details</h2><div className="student-attendance-grid"><article><span>Days school opened</span><strong>{studentReportCard.days_school_opened ?? '—'}</strong></article><article><span>Days attended</span><strong>{studentReportCard.days_attended ?? '—'}</strong></article></div><h3>Psychomotor assessment</h3><ul>{Object.entries(studentReportCard.psychomotor_scores || {}).map(([name,score])=><li key={name}>{name}: <strong>{score}</strong></li>)}</ul><h3>Affective behaviour</h3><ul>{Object.entries(studentReportCard.affective_scores || {}).map(([name,score])=><li key={name}>{name}: <strong>{score}</strong></li>)}</ul><p><strong>Class teacher:</strong> {studentReportCard.teacher_name || '—'}</p><p><strong>Class teacher's remark:</strong> {studentReportCard.teacher_remark || '—'}</p><p><strong>Principal's remark:</strong> {getPrincipalRemark(studentPerformanceSummary?.is_complete ? studentPerformanceSummary.average_score : null)}</p></div>}
                </>}
                {studentPortalNotice && <p className="notice" role="status">{studentPortalNotice}</p>}
                {studentReportCard && <button className="submit-button student-print-trigger" type="button" onClick={() => window.print()}><Printer size={17}/> Print report card</button>}
                {studentReportCard && <section className="student-print-sheet">
                  <header className="print-school-header">
                    <img className="print-school-logo" src="/birmenk-logo.PNG" alt="BIRMENK Schools logo" />
                    <div className="print-school-heading">
                      <h1>BIRMENK SCHOOLS</h1>
                      <p>{/creche|nursery|primary|basic/i.test(studentEnrollment?.class_name || '') ? 'Funmi Precious Street, Victory Estate, Econet Bus Stop, Off Lafenwa Itele, Ota, Ogun State.' : 'Deacon Babalola Street, Victory Estate, Off Lafenwa/Itele Road, Econet Bus Stop, Ayetoro Itele, Ota, Ogun State.'}</p>
                      <p>Tel: 09154615928, 08166017761 · Email: birmenkschools@gmail.com</p>
                    </div>
                  </header>
                  <div className="print-report-title"><h2>STUDENT PROGRESS REPORT CARD</h2><span>{studentTermOptions.find(term=>term.id===studentTermId)?.name || 'Academic Term'} · {studentEnrollment?.session_name || ''} SESSION</span></div>
                  <div className="print-student-details">
                    <p><span>Student Name</span><strong>{displayName}</strong></p>
                    <p><span>Admission Number</span><strong>{profile.admission_number || '—'}</strong></p>
                    <p><span>Class</span><strong>{studentEnrollment?.class_name || '—'}</strong></p>
                    <p><span>Academic Session</span><strong>{studentEnrollment?.session_name || '—'}</strong></p>
                    <p><span>Days School Opened</span><strong>{studentReportCard.days_school_opened ?? 'Not recorded'}</strong></p>
                    <p><span>Days Attended</span><strong>{studentReportCard.days_attended ?? 'Not recorded'}</strong></p>
                  </div>
                  <div className="print-section-heading">ACADEMIC PERFORMANCE</div>
                  <table className="print-results-table"><thead><tr><th>SUBJECT</th><th>CA (40)</th><th>EXAM (60)</th><th>TOTAL (100)</th><th>GRADE</th><th>CA %</th></tr></thead><tbody>
                    {studentCaResults.map(row=>{const unlocked=studentUnlockedResults.find(x=>x.subject_id===row.subject_id);const ca=row.ca_score;return <tr key={row.result_id}><td>{row.subject_name}</td><td>{ca ?? '—'}</td><td>{studentResultsUnlocked?(unlocked?.exam_score ?? 'Not recorded'):<span className="print-locked-pill">Locked</span>}</td><td>{studentResultsUnlocked?(unlocked?.total_score ?? 'Not recorded'):<span className="print-locked-pill">Locked</span>}</td><td>{studentResultsUnlocked?getAutomaticGrade(unlocked?.total_score):<span className="print-locked-pill">Locked</span>}</td><td>{ca===null||ca===undefined?'—':Math.round(Number(ca)/40*100)+'%'}</td></tr>})}
                  </tbody></table>
                  {!studentResultsUnlocked && <p className="print-score-note">Examination scores and final totals are protected. Enter this term's result access code in the student portal to view them.</p>}
                  <div className="print-summary-strip">
                    <div><span>Overall Total</span><strong>{studentPerformanceSummary?.is_complete ? Number(studentPerformanceSummary.total_score).toFixed(1) : 'Pending'}</strong></div>
                    <div><span>Overall Average</span><strong>{studentPerformanceSummary?.is_complete ? Number(studentPerformanceSummary.average_score).toFixed(2)+'%' : 'Pending'}</strong></div>
                    <div><span>Class Position</span><strong>{studentPerformanceSummary?.is_complete ? studentPerformanceSummary.class_position : 'Pending'}</strong></div>
                    <div><span>Subjects Offered</span><strong>{studentCaResults.length}</strong></div>
                    <div><span>Total CA Obtained</span><strong>{studentCaResults.reduce((sum,row)=>sum+(Number(row.ca_score)||0),0)} / {studentCaResults.length*40}</strong></div>
                    <div><span>CA Average</span><strong>{studentCaResults.length?Math.round(studentCaResults.reduce((sum,row)=>sum+(Number(row.ca_score)||0),0)/studentCaResults.length/40*100)+'%':'—'}</strong></div>
                    <div><span>Exam Status</span><strong>{studentResultsUnlocked?'Unlocked':'Protected'}</strong></div>
                  </div>
                  <div className="print-section-heading">ASSESSMENTS & DEVELOPMENT</div>
                  <div className="print-assessments">
                    <div><h3>PSYCHOMOTOR ASSESSMENT</h3><table><tbody>{Object.entries(studentReportCard.psychomotor_scores || {}).map(([name,score])=><tr key={name}><td>{name}</td><td><strong>{score || '—'}</strong></td></tr>)}</tbody></table><div className="print-rating-key"><strong>Rating scale</strong><span>1 – Needs Improvement</span><span>2 – Fair</span><span>3 – Good</span><span>4 – Very Good</span><span>5 – Excellent</span></div></div>
                    <div><h3>AFFECTIVE BEHAVIOUR</h3><table><tbody>{Object.entries(studentReportCard.affective_scores || {}).map(([name,score])=><tr key={name}><td>{name}</td><td><strong>{score || '—'}</strong></td></tr>)}</tbody></table></div>
                  </div>
                  <div className="print-remarks-area">
                    <div className="print-remarks">
                      <div><span>CLASS TEACHER'S REMARK</span><p>{studentReportCard.teacher_remark || '—'}</p></div>
                      <div><span>PRINCIPAL'S REMARK</span><p>{studentPerformanceSummary?.is_complete ? studentPerformanceSummary.principal_remark : 'Pending'}</p></div>
                    </div>
                    <div className="print-stamp-area"><span>OFFICIAL SCHOOL STAMP<img src="/Birmenk%20stamp.png" alt="BIRMENK Schools official stamp" /></span></div>
                  </div>
                  <footer className="print-report-footer"><span>birmenk-schools-result-portal.vercel.app</span><span>Generated: {new Date().toLocaleString()} · Page 1 of 1</span></footer>
                </section>}
              </div>
            </> : section === 'subjects' ? <div className="admin-panel">
              {studentEnrollment?.school_section === 'senior' ? <>
                <h2>{studentSubjectSelectionSaved ? 'My Senior Secondary Subjects' : 'Choose Your Senior Secondary Subjects'}</h2>
                <p className="panel-subtext">{studentSubjectSelectionSaved ? 'Your saved subject combination is carried forward when you progress to the next Senior Secondary class.' : 'Choose your department and subjects. Mathematics, English and your department’s compulsory subjects are automatically included.'}</p>
                {!studentSubjectSelectionSaved ? <>
                  <label className="teacher-student-picker">Department
                    <select value={studentSubjectDepartment} onChange={e => {
                      const nextDepartment = e.target.value;
                      const subjects = studentSubjectRows.map(row => ({ id: row.subject_id, name: row.subject_name }));
                      const previousRequired = mandatorySeniorSubjectIds(subjects, studentSubjectDepartment);
                      const required = mandatorySeniorSubjectIds(subjects, nextDepartment);
                      setStudentSubjectDepartment(nextDepartment);
                      setStudentSubjectSelectedIds(current => [...new Set([...current.filter(id => !previousRequired.includes(id) || required.includes(id)), ...required])]);
                    }}>
                      <option value="">Choose department</option>{seniorDepartments.map(dept => <option key={dept.value} value={dept.value}>{dept.label}</option>)}
                    </select>
                  </label>
                  {studentSubjectRows.length ? <div className="subject-selection-list">{studentSubjectRows.map(row => {
                    const required = mandatorySeniorSubjectIds(studentSubjectRows.map(item => ({ id: item.subject_id, name: item.subject_name })), studentSubjectDepartment);
                    const compulsory = required.includes(row.subject_id);
                    return <label className="subject-selection-item" key={row.subject_id}>
                      <input type="checkbox" checked={studentSubjectSelectedIds.includes(row.subject_id) || compulsory} disabled={!studentSubjectDepartment || compulsory} onChange={e => setStudentSubjectSelectedIds(current => e.target.checked ? [...current, row.subject_id] : current.filter(id => id !== row.subject_id))}/>
                      {row.subject_name}{compulsory ? ' · Compulsory' : ''}
                    </label>;
                  })}</div> : <p className="empty-state">No Senior Secondary subjects have been added by the school yet. Please contact the administrator.</p>}
                  <button className="submit-button" type="button" onClick={saveStudentSubjectSelection} disabled={studentSubjectBusy || !studentSubjectDepartment || !studentSubjectRows.length}>{studentSubjectBusy ? 'Saving…' : 'Save my subjects'}</button>
                </> : <>
                  <p><strong>Department:</strong> {seniorDepartments.find(dept => dept.value === studentSubjectDepartment)?.label || studentSubjectDepartment}</p>
                  <div className="simple-chip-list">{studentSubjectRows.filter(row => row.is_selected).map(row => <span className="simple-chip" key={row.subject_id}>{row.subject_name}</span>)}</div>
                </>}
              </> : <>
                <h2>Subjects on published results</h2>
                {studentCaResults.length ? <div className="simple-chip-list">{studentCaResults.map(row=><span className="simple-chip" key={row.subject_id}>{row.subject_name}</span>)}</div> : <p className="empty-state">Subjects will appear here when results are published.</p>}
              </>}
            </div> : <div className="admin-panel"><h2>{displayName}</h2><p>Email: {profile.email || '—'}</p><p>Admission number: {profile.admission_number || '—'}</p><p>Class: {studentEnrollment?.class_name || '—'}</p><p>Academic session: {studentEnrollment?.session_name || '—'}</p></div>}
          </> : <>
            <button className="back-button" onClick={() => { setSection('home'); setUserNotice(''); }}><ArrowLeft size={17} /> Back to dashboard</button>
            <span className="portal-kicker">ADMINISTRATION</span>
            <h1>{activeSection?.title || (section === 'subjects' ? (isAdmin ? 'My subjects' : 'My assigned class') : (isAdmin ? 'My results' : 'Prepare Report Cards'))}</h1>
            <p className="portal-intro">{activeSection?.description || (section === 'results' && !isAdmin ? 'Choose a student from your assigned class and complete their report card.' : 'This section is being connected to your school records.')}</p>

            {section === 'codes' && isAdmin ? <div className="academic-management">
              <details className="admin-panel collapsible-panel" name="admin-page-dropdowns" open><summary className="collapsible-heading"><span><strong>Generate student result codes</strong><small>Create, copy and print access codes for a selected term.</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content"><div className="panel-heading"><div><h2>Generate student result codes</h2><p>Generate one private code per active student enrolled in the selected term. Regenerating replaces all previous codes for that term.</p></div><button className="refresh-button" type="button" onClick={loadResultCodeOptions} disabled={codesBusy}><RefreshCw size={16}/> Refresh</button></div>
                <div className="stacked-admin-form">
                  <label>Academic session<select value={codeTerms.find(x=>x.id===codeTermId)?.session_id || ''} onChange={e=>{const term=codeTerms.find(x=>x.session_id===e.target.value);setCodeTermId(term?.id || '');setGeneratedCodes([]);}}><option value="">Select session</option>{codeSessions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                  <label>Term<select value={codeTermId} onChange={e=>{setCodeTermId(e.target.value);setGeneratedCodes([]);}}><option value="">Select term</option>{codeTerms.filter(x=>x.session_id===(codeTerms.find(t=>t.id===codeTermId)?.session_id || codeSessions.find(s=>s.is_current)?.id || codeSessions[0]?.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                  <button className="submit-button" type="button" onClick={generateResultAccessCodes} disabled={codesBusy || !codeTermId}>{codesBusy ? 'Generating…' : 'Generate access codes'}</button>
                </div>
                <p className="panel-subtext">Each code unlocks the student’s published exam scores and total for all applicable subjects in that term. CA scores remain available without a code. The portal stores only a secure hash of each code, so previously generated plain-text codes cannot be retrieved later.</p>
                {codesNotice && <p className="notice" role="status">{codesNotice}</p>}
                {generatedCodes.length > 0 && <div className="academic-group"><h3>Newly generated codes ({generatedCodes.length})</h3><div className="user-list">{generatedCodes.map(item=><article className="user-row" key={item.student_id}><div><strong>{item.student_name}</strong><span>{item.admission_number || 'No admission number'}</span></div><strong className="access-code-value">{item.access_code}</strong></article>)}</div><div className="panel-heading"><button className="refresh-button" type="button" onClick={()=>navigator.clipboard.writeText(generatedCodes.map(x=>[x.student_name,x.admission_number||'',x.access_code].join('\\t')).join('\\n')).then(()=>setCodesNotice('All generated codes copied. Store and distribute them securely.')).catch(()=>setCodesNotice('Copy was unavailable on this browser. You can select and copy the codes manually.'))}>Copy all codes</button><button className="submit-button" type="button" onClick={printGeneratedCodesPdf}>Print / Save as PDF</button></div></div>}
              </div></details>
            </div> : section === 'senior-subjects' && isAdmin ? <div className="academic-management">
              <div className="admin-panel">
                <div className="panel-heading"><div><h2>Senior subject corrections</h2><p>{seniorCorrectionRows.length} active Senior students in the current academic session. Administrators can correct departments and edit each student's individual subjects.</p></div><button className="refresh-button" type="button" onClick={loadSeniorSubjectCorrections} disabled={seniorCorrectionBusy}><RefreshCw size={16}/> Refresh</button></div>
                {seniorCorrectionBusy && !seniorCorrectionRows.length && <p className="empty-state">Loading senior student selections…</p>}
                {seniorCorrectionRows.map(row => <details className="admin-panel result-detail-panel senior-correction-item" name="senior-student-corrections" key={row.enrollment_id}>
                  <summary className="collapsible-heading senior-correction-summary">
                    <span><strong>{row.student_name}</strong><small>{row.admission_number || 'No admission number'} · {row.class_name} · {row.department ? (seniorDepartments.find(item => item.value === row.department)?.label || row.department) : 'Department not selected'}</small></span>
                    <span className="senior-correction-menu" aria-label="Open student correction menu"><Menu size={20}/></span>
                  </summary>
                  <div className="collapsible-content">
                    <p className="panel-subtext"><strong>Currently selected subjects:</strong> {(seniorCorrectionSelections[row.enrollment_id] || []).map(id => seniorCorrectionSubjects.find(subject => subject.id === id)?.name).filter(Boolean).join(', ') || 'No subjects saved yet.'}</p>
                    <div className="stacked-admin-form">
                      <label>Correct department<select value={seniorCorrectionDepartments[row.enrollment_id] || ''} onChange={event => {
                        const nextDepartment = event.target.value;
                        const requiredIds = getCompulsorySeniorSubjectIds(seniorCorrectionSubjects, nextDepartment);
                        const allDepartmentSpecificIds = [...new Set(Object.values(seniorDepartmentCompulsoryNames).flat())];
                        const commonIds = getCompulsorySeniorSubjectIds(seniorCorrectionSubjects, 'science').filter(id => {
                          const subject = seniorCorrectionSubjects.find(item => item.id === id);
                          return subject && seniorCommonCompulsoryNames.includes(subject.name.trim().toLowerCase());
                        });
                        const nextOptionalIds = (seniorCorrectionSelections[row.enrollment_id] || []).filter(id => {
                          const subject = seniorCorrectionSubjects.find(item => item.id === id);
                          return subject && !allDepartmentSpecificIds.includes(subject.name.trim().toLowerCase());
                        });
                        setSeniorCorrectionDepartments(current => ({...current, [row.enrollment_id]: nextDepartment}));
                        setSeniorCorrectionSelections(current => ({...current, [row.enrollment_id]: [...new Set([...commonIds, ...requiredIds, ...nextOptionalIds])]}));
                      }}><option value="">Choose department</option>{seniorDepartments.map(dept => <option key={dept.value} value={dept.value}>{dept.label}</option>)}</select></label>
                    </div>
                    <button className="submit-button" type="button" disabled={seniorCorrectionBusy || !seniorCorrectionDepartments[row.enrollment_id] || seniorCorrectionDepartments[row.enrollment_id] === row.department} onClick={() => correctSeniorStudentDepartment(row)}>Approve department correction</button>
                    <div className="academic-group">
                      <h3>Edit individual subjects</h3>
                      <p className="panel-subtext">Compulsory subjects for the selected department are checked automatically and locked. Only electives can be ticked or unticked. Save the department correction first if you change the department above.</p>
                      <div className="subject-admin-list">
                        {seniorCorrectionSubjects.map(subject => {
                          const department = seniorCorrectionDepartments[row.enrollment_id] || row.department;
                          const compulsory = getCompulsorySeniorSubjectIds(seniorCorrectionSubjects, department).includes(subject.id);
                          const selected = compulsory || (seniorCorrectionSelections[row.enrollment_id] || []).includes(subject.id);
                          return <label className="subject-admin-row" key={subject.id}>
                            <span className="subject-admin-name"><strong>{subject.name}</strong>{compulsory && <small>Compulsory</small>}</span>
                            <input type="checkbox" checked={selected} disabled={seniorCorrectionBusy || compulsory || !department} onChange={event => setSeniorCorrectionSelections(current => ({...current, [row.enrollment_id]: event.target.checked ? [...(current[row.enrollment_id] || []), subject.id] : (current[row.enrollment_id] || []).filter(id => id !== subject.id)}))}/>
                          </label>;
                        })}
                      </div>
                      <button className="submit-button" type="button" disabled={seniorCorrectionBusy || !seniorCorrectionDepartments[row.enrollment_id] || seniorCorrectionDepartments[row.enrollment_id] !== row.department} onClick={() => saveSeniorStudentSubjects(row)}>Save subject changes</button>
                    </div>
                  </div>
                </details>)}
                {!seniorCorrectionBusy && !seniorCorrectionRows.length && !seniorCorrectionNotice && <p className="empty-state">There are no senior student enrolments in the current academic session.</p>}
                {seniorCorrectionNotice && <p className="notice" role="status">{seniorCorrectionNotice}</p>}
                <p className="panel-subtext">The correction keeps compatible electives and any subjects with existing result records. Existing result rows are never deleted.</p>
              </div>
            </div> : section === 'results' && isAdmin ? <div className="academic-management">
              <details className="admin-panel collapsible-panel" name="admin-page-dropdowns" open><summary className="collapsible-heading"><span><strong>Review class results</strong><small>Review scores, edit reports and publish or reopen class results.</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content"><div className="admin-panel"><div className="panel-heading"><div><h2>Review class results</h2><p>Check score entry, correct marks and add the Principal's Remark before publishing.</p></div><button className="refresh-button" type="button" onClick={loadAdminResults} disabled={adminResultsBusy}><RefreshCw size={16}/> Refresh</button></div>
                <div className="stacked-admin-form">
                  <label>Academic session<select value={resultSessionId} onChange={e=>{const id=e.target.value;setResultSessionId(id);const next=resultTerms.filter(t=>t.session_id===id);setResultTermId(next.find(t=>t.is_current)?.id||next[0]?.id||'');}}><option value="">Select session</option>{resultSessions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                  <label>Term<select value={resultTermId} onChange={e=>setResultTermId(e.target.value)}><option value="">Select term</option>{resultTerms.filter(x=>x.session_id===resultSessionId).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                  <label>Class<select value={resultClassId} onChange={e=>setResultClassId(e.target.value)}><option value="">Select class</option>{resultClasses.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                </div>
                {adminResultsBusy && <p className="empty-state">Loading class results…</p>}
                {!adminResultsBusy && adminReportRows.length > 0 && <>
                  <div className="class-score-sheet">
                    <div className="score-sheet-heading"><div><h3>Class score sheet</h3><p>Each row represents one student. Scroll sideways to view all subjects and their CA, exam and total scores. Select a student to edit or publish their report card.</p></div><span>{adminReportRows.length} students</span></div><button className="refresh-button" type="button" onClick={()=>printScoreListPdf({title:"BIRMENK Schools — Class Score List",className:resultClasses.find(x=>x.id===resultClassId)?.name||"Class",sessionName:resultSessions.find(x=>x.id===resultSessionId)?.name||"",termName:resultTerms.find(x=>x.id===resultTermId)?.name||"",rows:adminReportRows,subjects:[...new Map(adminReportRows.flatMap(row=>row.subjects).map(subject=>[subject.subjectId,{id:subject.subjectId,name:subject.subjectName}])).values()]})}>Download score list (PDF)</button>
                    <div className="admin-panel score-import-panel">
                      <h3>Upload one Excel score sheet</h3>
                      <p className="panel-subtext">One row per student, with CA and Exam columns for every subject offered by this class.</p>
                      <div className="stacked-admin-form">
                        <button className="refresh-button" type="button" disabled={!adminReportRows.length} onClick={()=>makeScoreImportTemplate(adminReportRows,[...new Map(adminReportRows.flatMap(row=>row.subjects).map(subject=>[subject.subjectId,{id:subject.subjectId,name:subject.subjectName}])).values()],resultClasses.find(x=>x.id===resultClassId)?.name)}>Download class Excel template</button>
                        <label>Completed class Excel file<input type="file" accept=".xlsx,.xls" onChange={event=>readScoreImportFile(event.target.files?.[0],adminReportRows,[...new Map(adminReportRows.flatMap(row=>row.subjects).map(subject=>[subject.subjectId,{id:subject.subjectId,name:subject.subjectName}])).values()])}/></label>
                      </div>
                      {scoreImportFileName&&<p className="panel-subtext">File: {scoreImportFileName} · {scoreImportRows.length} matched students · {scoreImportErrors.length} errors</p>}
                      {scoreImportErrors.length>0&&<ul className="import-error-list">{scoreImportErrors.map((error,index)=><li key={index}>{error}</li>)}</ul>}
                      {scoreImportNotice&&<p className="notice" role="status">{scoreImportNotice}</p>}
                      <button className="submit-button" type="button" disabled={scoreImportBusy||!scoreImportRows.length||scoreImportErrors.length>0} onClick={()=>confirmScoreImport('admin')}>{scoreImportBusy?'Importing scores…':'Confirm and import all scores'}</button>
                    </div>
                      {scoreImportFileName&&<p className="panel-subtext">File: {scoreImportFileName} · {scoreImportRows.length} matched rows · {scoreImportErrors.length} errors</p>}
                      {scoreImportErrors.length>0&&<ul className="import-error-list">{scoreImportErrors.map((error,index)=><li key={index}>{error}</li>)}</ul>}
                      {scoreImportRows.length>0&&scoreImportErrors.length===0&&<p className="panel-subtext">Ready to import {scoreImportRows.length} matched student records. Existing scores may be replaced after confirmation.</p>}
                      {scoreImportNotice&&<p className="notice" role="status">{scoreImportNotice}</p>}
                      <button className="submit-button" type="button" disabled={scoreImportBusy||!scoreImportSubjectId||!scoreImportRows.length||scoreImportErrors.length>0} onClick={()=>confirmScoreImport('admin')}>{scoreImportBusy?'Importing scores…':'Confirm and import scores'}</button>
                    </div>
                    <div className="academic-group"><p className="panel-subtext">{adminReportRows.filter(row=>row.subjects.length>0&&row.subjects.every(x=>x.ca!==''&&x.ca!==null&&x.exam!==''&&x.exam!==null)).length} of {adminReportRows.length} student reports have all required scores entered. Results are published for the whole class together.</p><div className="panel-heading"><button className="submit-button" type="button" onClick={publishAdminClassResults} disabled={adminResultsBusy||!adminReportRows.length}>{adminResultsBusy?'Please wait…':'Publish Class Results'}</button><button className="refresh-button" type="button" onClick={reopenAdminClassResults} disabled={adminResultsBusy||!adminReportRows.some(row=>row.reportStatus==='published')}>Reopen Results for Corrections</button></div></div>
                    <div className="results-roster-table score-sheet-scroll"><table className="score-matrix"><thead><tr><th className="student-name-column">Student</th><th>Admission no.</th><th>Class position</th><th>Overall %</th>{[...new Map(adminReportRows.flatMap(row=>row.subjects).map(subject=>[subject.subjectId,{id:subject.subjectId,name:subject.subjectName}])).values()].map(subject=><th key={subject.id}>{subject.name}<small>CA / Exam / Total / Grade</small></th>)}</tr></thead><tbody>{adminReportRows.map(row=><tr key={row.enrollmentId} className={adminSelectedEnrollmentId===row.enrollmentId?'selected-result-row':''} onClick={()=>{setAdminSelectedEnrollmentId(row.enrollmentId);setAdminScoreSubjectId(row.subjects[0]?.subjectId||'');setAdminScoreForm({ca:row.subjects[0]?.ca??'',exam:row.subjects[0]?.exam??''});}}><td className="student-name-column"><button type="button" className="student-row-link" onClick={event=>{event.stopPropagation();setAdminSelectedEnrollmentId(row.enrollmentId);setAdminScoreSubjectId(row.subjects[0]?.subjectId||'');setAdminScoreForm({ca:row.subjects[0]?.ca??'',exam:row.subjects[0]?.exam??''});}}>{row.studentName}</button><small>{row.reportStatus==='published'?'Published':row.subjects.length&&row.subjects.every(x=>x.ca!==''&&x.exam!=='')?'Complete':'In progress'}</small></td><td>{row.admissionNumber||'—'}</td><td>{row.classPosition ? `${row.classPosition}${row.classPosition===1?'st':row.classPosition===2?'nd':row.classPosition===3?'rd':'th'}` : 'Pending'}</td><td>{row.overallPercentage == null ? 'Pending' : row.overallPercentage.toFixed(2) + '%'}</td>{[...new Map(adminReportRows.flatMap(item=>item.subjects).map(subject=>[subject.subjectId,{id:subject.subjectId}])).values()].map(subject=>{const score=row.subjects.find(item=>item.subjectId===subject.id);if(!score)return <td key={subject.id} className="not-offered-cell">—</td>;const total=score.ca!==''&&score.ca!==null&&score.exam!==''&&score.exam!==null?Number(score.ca)+Number(score.exam):null;return <td key={subject.id}><span className="score-cell-values">{score.ca===''?'–':score.ca} / {score.exam===''?'–':score.exam} / <strong>{total===null?'–':total}</strong> / <strong>{getAutomaticGrade(total)}</strong></span></td>;})}</tr>)}</tbody></table></div>
                  </div>
                </>}
                {!adminResultsBusy && adminSelectedEnrollmentId && (()=>{const row=adminReportRows.find(x=>x.enrollmentId===adminSelectedEnrollmentId);if(!row)return null;const selected=row.subjects.find(x=>x.subjectId===adminScoreSubjectId)||row.subjects[0];return <article className="admin-panel result-detail-panel">
                  <div className="panel-heading"><div><h2>{row.studentName}</h2><p>{row.admissionNumber||'No admission number'} · {row.subjects.length} applicable subjects</p></div><button type="button" className="refresh-button" onClick={()=>setAdminSelectedEnrollmentId('')}>Back to class list</button></div>
                  {!row.subjects.length?<p className="empty-state">No subjects are assigned to this student yet. Check the student's subject selection.</p>:<>
                    <div className="stacked-admin-form">
                      <label>Subject<select value={adminScoreSubjectId} onChange={e=>{const subject=row.subjects.find(x=>x.subjectId===e.target.value);setAdminScoreSubjectId(e.target.value);setAdminScoreForm({ca:subject?.ca??'',exam:subject?.exam??''});}}>{row.subjects.map(x=><option key={x.subjectId} value={x.subjectId}>{x.subjectName}</option>)}</select></label>
                      <label>Test / CA score (0–40)<input type="number" min="0" max="40" step="0.5" value={adminScoreForm.ca} onChange={e=>setAdminScoreForm(v=>({...v,ca:e.target.value}))}/></label>
                      <label>Exam score (0–60)<input type="number" min="0" max="60" step="0.5" value={adminScoreForm.exam} onChange={e=>setAdminScoreForm(v=>({...v,exam:e.target.value}))}/></label>
                      <label>Total<input readOnly value={adminScoreForm.ca!==''&&adminScoreForm.exam!==''?Number(adminScoreForm.ca)+Number(adminScoreForm.exam):'Pending'}/></label>
                    </div>
                    <button className="submit-button" type="button" disabled={reportSavingId===row.enrollmentId||row.reportStatus==='published'} onClick={()=>{const subjects=row.subjects.map(x=>x.subjectId===adminScoreSubjectId?{...x,ca:adminScoreForm.ca,exam:adminScoreForm.exam}:x);saveAdminStudentReport({...row,subjects});}}>Save this subject's scores</button>
                  </>}
                  
                  <div className="panel-heading"><button className="submit-button" type="button" disabled={reportSavingId===row.enrollmentId||row.reportStatus==='published'} onClick={()=>saveAdminStudentReport(row)}>Save scores & assessments</button><span className="admin-role-note">{row.reportStatus==='published'?'Published — reopen the whole class to make corrections.':'Not yet published'}</span></div>
                </article>})()}
                {!adminResultsBusy && resultSessionId && resultTermId && resultClassId && !adminReportRows.length && <p className="empty-state">No students are enrolled in this class for the selected academic session.</p>}
                {adminResultsNotice && <p className="notice" role="status">{adminResultsNotice}</p>}
              </div></div></details>
            </div> : section === 'enrolments' ? <div className="academic-management">
              <details className="admin-panel collapsible-panel" name="admin-page-dropdowns">
                <summary className="collapsible-heading"><span><strong>Academic sessions</strong><small>Create a school year and view existing sessions.</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary>
                <div className="collapsible-content"><div className="panel-heading"><span></span><button className="refresh-button" type="button" onClick={loadEnrollmentData} disabled={enrollmentBusy}><RefreshCw size={16}/> Refresh</button></div>
                  <form className="stacked-admin-form" onSubmit={createAcademicSession}><label>Choose academic session<select value={sessionForm.name} onChange={e=>setSessionForm(v=>({...v,name:e.target.value}))} required><option value="">Select academic year</option>{academicSessionChoices.map(year=><option key={year} value={year}>{year}</option>)}</select></label><label className="check-line"><input type="checkbox" checked={sessionForm.is_current} onChange={e=>setSessionForm(v=>({...v,is_current:e.target.checked}))}/> Set as current session</label><button className="submit-button" type="submit" disabled={enrollmentBusy}>{enrollmentBusy?'Creating…':'Create session'}</button></form>
                  <div className="stacked-admin-form">
                    <label>Choose current academic session<select value={currentSessionSelectionId} onChange={e=>setCurrentSessionSelectionId(e.target.value)}><option value="">Select session</option>{academicSessions.map(session=><option key={session.id} value={session.id}>{session.name}{session.is_current?' · Current':''}</option>)}</select></label>
                    <button className="submit-button" type="button" onClick={setCurrentAcademicSession} disabled={enrollmentBusy||!currentSessionSelectionId}>{enrollmentBusy?'Updating…':'Set selected session as current'}</button>
                  </div>
                                    <div className="simple-chip-list">{academicSessions.map(x=><span className="simple-chip" key={x.id}>{x.name}{x.is_current?' · Current':''}</span>)}{!academicSessions.length&&<p className="empty-state">No academic sessions yet.</p>}</div>
                </div>
              </details>
              <details className="admin-panel collapsible-panel" name="admin-page-dropdowns" open>
                <summary className="collapsible-heading"><span><strong>Terms</strong><small>Choose which term is currently active.</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary>
                <div className="collapsible-content"><p className="panel-subtext">Each academic session automatically has First Term, Second Term and Third Term.</p>
                  <div className="stacked-admin-form">
                    <label>Current academic term<select value={currentTermSelectionId} onChange={e=>setCurrentTermSelectionId(e.target.value)}><option value="">Select the term we are currently in</option>{academicSessions.map(session=><optgroup key={session.id} label={session.name}>{academicTerms.filter(term=>term.session_id===session.id).map(term=><option key={term.id} value={term.id}>{term.name}{term.is_current?' · Current':''}</option>)}</optgroup>)}</select></label>
                    <button className="submit-button" type="button" onClick={setCurrentAcademicTerm} disabled={enrollmentBusy||!currentTermSelectionId}>{enrollmentBusy?'Updating…':'Set selected term as current'}</button>
                  </div>
                  {academicSessions.map(session=><div className="academic-group" key={session.id}><h3>{session.name}</h3><div className="simple-chip-list">{academicTerms.filter(t=>t.session_id===session.id).map(t=><span className="simple-chip" key={t.id}>{t.name}{t.is_current?' · Current':''}</span>)}{!academicTerms.some(t=>t.session_id===session.id)&&<p className="empty-state">No terms created for this session.</p>}</div></div>)}
                  {enrollmentNotice&&<p className="notice" role="status">{enrollmentNotice}</p>}
                </div>
              </details>
              <details className="admin-panel collapsible-panel">
                <summary className="collapsible-heading"><span><strong>Bulk enrol students</strong><small>Enrol multiple students and review existing enrolments ({existingEnrollments.length}).</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary>
                <div className="collapsible-content"><p className="panel-subtext">Select several students and place them in a class for the chosen academic session. Students already enrolled in that session are skipped to prevent duplicates.</p>
                  <form className="stacked-admin-form" onSubmit={enrolStudentsInBulk}>
                    <label>Class<select value={enrollmentForm.class_id} onChange={e=>setEnrollmentForm(v=>({...v,class_id:e.target.value}))} required><option value="">Select class</option>{schoolClasses.map(x=><option key={x.id} value={x.id}>{x.name} · {x.school_section==='creche'?'Crèche':x.school_section==='nursery'?'Nursery':x.school_section==='senior'?'Senior':x.school_section==='junior'?'Junior':'Primary'}</option>)}</select></label>
                    <label>Academic session<select value={enrollmentForm.session_id} onChange={e=>setEnrollmentForm(v=>({...v,session_id:e.target.value}))} required><option value="">Select session</option>{academicSessions.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                    <div className="panel-heading"><h3>Select students ({selectedEnrollmentStudents.length} selected)</h3><button className="refresh-button" type="button" onClick={() => { const enrolled = new Set(existingEnrollments.filter(x=>x.session_id===enrollmentForm.session_id).map(x=>x.student_id)); setSelectedEnrollmentStudents(enrollableStudents.filter(x=>!enrolled.has(x.id)).map(x=>x.id)); }}>Select all eligible</button></div>
                    <div className="subject-selection-list">{enrollableStudents.map(student=>{const enrolled=existingEnrollments.some(x=>x.student_id===student.id&&x.session_id===enrollmentForm.session_id);return <label className="subject-selection-item" key={student.id}><input type="checkbox" checked={selectedEnrollmentStudents.includes(student.id)} disabled={enrolled||!enrollmentForm.session_id} onChange={e=>setSelectedEnrollmentStudents(current=>e.target.checked?[...current,student.id]:current.filter(id=>id!==student.id))}/><span>{student.full_name}{student.admission_number?' · '+student.admission_number:''}{enrolled?' · Already enrolled':''}</span></label>;})}</div>
                    <button className="submit-button" type="submit" disabled={enrollmentBusy||!selectedEnrollmentStudents.length||!schoolClasses.length||!academicSessions.length}>Enrol {selectedEnrollmentStudents.length || ''} selected student(s)</button>
                  </form>
                  <h3>Current enrolments ({existingEnrollments.length})</h3>
                  <div className="enrolment-session-groups">
                    {academicSessions.filter(session=>existingEnrollments.some(en=>en.session_id===session.id)).map(session=>{
                      const sessionEnrollments=existingEnrollments.filter(en=>en.session_id===session.id);
                      return <details className="academic-group collapsible-panel" name="enrolment-session-groups" key={session.id}>
                        <summary className="collapsible-heading"><span><strong>{session.name}</strong><small>{sessionEnrollments.length} enrolled student(s)</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary>
                        <div className="collapsible-content">
                          {schoolClasses.filter(cls=>sessionEnrollments.some(en=>en.class_id===cls.id)).map(cls=>{
                            const classEnrollments=sessionEnrollments.filter(en=>en.class_id===cls.id);
                            return <details className="academic-group collapsible-panel" name={`enrolment-classes-${session.id}`} key={cls.id}>
                              <summary className="collapsible-heading"><span><strong>{cls.name}</strong><small>{classEnrollments.length} student(s)</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary>
                              <div className="collapsible-content"><div className="user-list">
                                {classEnrollments.map(en=>{const student=enrollableStudents.find(x=>x.id===en.student_id);return <article className="user-row" key={en.id}><div><strong>{student?.full_name||'Student record'}</strong><span>{student?.admission_number||'No admission number'}</span></div><button className="refresh-button" type="button" disabled={enrollmentBusy} onClick={()=>revertStudentEnrollment(en)}>Revert enrolment</button></article>;})}
                              </div></div>
                            </details>;
                          })}
                        </div>
                      </details>;
                    })}
                    {!existingEnrollments.length&&<p className="empty-state">No students enrolled yet.</p>}
                  </div>
                </div>
              </details>{enrollmentNotice&&<p className="notice" role="status">{enrollmentNotice}</p>}
            </div> : section === 'classes' ? <div className="academic-management">
              <details className="admin-panel collapsible-panel" name="admin-page-dropdowns" open><summary className="collapsible-heading"><span><strong>School classes</strong><small>Add and manage Crèche, Nursery, Primary and Secondary classes.</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content"><div className="panel-heading"><div><h2>School classes</h2><p>Add every class name and place it under the correct school section.</p></div><button className="refresh-button" onClick={loadAcademicData} disabled={academicBusy}><RefreshCw size={16} /> Refresh</button></div>
                <form className="stacked-admin-form" onSubmit={addSchoolClass}>
                  <label>School section<select value={newClassSection} onChange={e=>setNewClassSection(e.target.value)} required>{schoolSections.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
                  <label>Class name<input value={newClassName} onChange={e=>setNewClassName(e.target.value)} placeholder="e.g. Primary 1, JSS 1, SS 1" required /></label>
                  <button className="submit-button" type="submit" disabled={academicBusy}>Add class</button>
                </form>
                {schoolSections.map(sectionItem=><details className="academic-group collapsible-panel" name="class-section-dropdowns" key={sectionItem.value}><summary className="collapsible-heading"><span><strong>{sectionItem.label}</strong><small>{schoolClasses.filter(x=>x.school_section===sectionItem.value).length} classes</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content"><div className="simple-chip-list">{schoolClasses.filter(x=>x.school_section===sectionItem.value).map(x=><span className="simple-chip" key={x.id}>{x.name}<button type="button" className="icon-danger-button" title={`Remove ${x.name}`} aria-label={`Remove ${x.name}`} disabled={academicBusy} onClick={()=>removeSchoolClass(x)}><Trash2 size={14}/></button></span>)}{!schoolClasses.some(x=>x.school_section===sectionItem.value)&&<p className="empty-state">No classes added in this section yet.</p>}</div></div></details>)}
              </div></details>
              <details className="admin-panel collapsible-panel" name="admin-page-dropdowns"><summary className="collapsible-heading"><span><strong>School subjects</strong><small>Manage subjects for each school section.</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content"><div className="admin-panel"><h2 className="academic-title">School subjects</h2><p className="panel-subtext">Add the complete subject list for each school section. Every Primary and Junior Secondary student takes all subjects in their section. Senior Secondary students have individually selected subject combinations. Students in the same department may offer different subjects.</p>
                <form className="stacked-admin-form" onSubmit={addSchoolSubject}>
                  <label>School section<select value={newSubjectSection} onChange={e=>setNewSubjectSection(e.target.value)} required>{schoolSections.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
                  <label>Subject name<input value={newSubjectName} onChange={e=>setNewSubjectName(e.target.value)} placeholder="e.g. Mathematics" required /></label>
                  <button className="submit-button" type="submit" disabled={academicBusy}>Add subject</button>
                </form>
                {schoolSections.map(sectionItem=><details className="academic-group collapsible-panel" name="subject-section-dropdowns" key={sectionItem.value}><summary className="collapsible-heading"><span><strong>{sectionItem.label} subjects</strong><small>{schoolSubjects.filter(x=>x.school_section===sectionItem.value).length} subjects</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content">{schoolSubjects.filter(x=>x.school_section===sectionItem.value).length ? <div className="subject-admin-list">{schoolSubjects.filter(x=>x.school_section===sectionItem.value).map(x=><div className="subject-admin-row" key={x.id}><div className="subject-admin-name"><strong>{x.name}</strong><button type="button" className="icon-danger-button" aria-label={`Remove ${x.name}`} title={`Remove ${x.name}`} disabled={academicBusy} onClick={()=>removeSchoolSubject(x)}><Trash2 size={15}/></button></div></div>)}</div> : <p className="empty-state">No subjects added in this section yet.</p>}</div></details>)}
              </div></div></details>
              <details className="admin-panel collapsible-panel" name="admin-page-dropdowns"><summary className="collapsible-heading"><span><strong>Assign class teacher</strong><small>Choose or unassign the teacher responsible for each class.</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content"><div className="admin-panel"><h2 className="academic-title">Assign class teacher</h2><p className="panel-subtext">Choose one teacher for a class. That teacher enters scores for every subject using the handwritten marks from subject teachers.</p>
                <form className="stacked-admin-form" onSubmit={assignTeacherToClass}><label>Class teacher<select value={assignmentForm.teacher_id} onChange={e=>setAssignmentForm({...assignmentForm,teacher_id:e.target.value})} required><option value="">Select teacher</option>{schoolTeachers.map(x=><option key={x.id} value={x.id}>{x.full_name||x.email}</option>)}</select></label>
                  <label>Assigned class<select value={assignmentForm.class_id} onChange={e=>setAssignmentForm({...assignmentForm,class_id:e.target.value})} required><option value="">Select class</option>{schoolClasses.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                  <p className="admin-role-note">The assigned teacher can prepare report cards and enter all subjects for this class. Subject teachers do not need portal accounts.</p>
                  <button className="submit-button" type="submit" disabled={academicBusy||!schoolTeachers.length||!schoolClasses.length}>Assign class teacher</button></form>
                {classTeacherAssignments.length>0&&<div className="academic-group"><h3>Current class teachers</h3><div className="user-list">{classTeacherAssignments.map(assignment=>{const teacher=schoolTeachers.find(x=>x.id===assignment.teacher_id);const schoolClass=schoolClasses.find(x=>x.id===assignment.class_id);return <article className="user-row" key={assignment.id}><div><strong>{teacher?.full_name||'Teacher account'}</strong><span>{schoolClass?.name||'Class'}</span></div><button type="button" className="refresh-button" disabled={academicBusy} onClick={()=>unassignClassTeacher(assignment)}>Unassign</button></article>;})}</div></div>}{!schoolTeachers.length&&<p className="empty-state">Create an active teacher account in User Management before assigning a class teacher.</p>}
              </div></div></details>{academicNotice&&<p className="notice" role="status">{academicNotice}</p>}
            </div> : section === 'users' ? <div className="admin-panel">
              <details className="collapsible-panel user-management-dropdown" name="admin-page-dropdowns" open><summary className="collapsible-heading"><span><strong>Create account</strong><small>Add a student or teacher to BIRMENK Schools.</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content">
              <div className="panel-heading"><div><h2>Create account</h2><p>Add a student or teacher to BIRMENK Schools.</p></div><button className="refresh-button" onClick={loadUsers} disabled={usersLoading}><RefreshCw size={16} /> Refresh</button></div>
              <form className="admin-form" onSubmit={createSchoolUser}>
                <label>Full name<input value={userForm.full_name} onChange={e => setUserForm({...userForm, full_name:e.target.value})} required placeholder="Enter full name" /></label>
                <label>Email address<input type="email" value={userForm.email} onChange={e => setUserForm({...userForm, email:e.target.value})} required placeholder="name@example.com" /></label>
                <label>Account type<select value={userForm.role} onChange={e => setUserForm({...userForm, role:e.target.value, password:''})}><option value="student">Student</option><option value="teacher">Teacher</option><option value="admin">Administrator</option></select></label>
                {userForm.role === 'student' ? <p className="admin-role-note">Admission number will be generated automatically. Tell students that their temporary password is their first name followed by 1234 (for example, Adewale1234). Share it privately and have the student change it after signing in.</p> : userForm.role === 'teacher' ? <p className="admin-role-note">Staff number will be generated automatically in the format BMS-STAFF-YYYY-###. The temporary password will be the teacher's first name followed by 1234. Share it privately and ask the teacher to change it after signing in.</p> : <><p className="admin-role-note">Administrator accounts can manage the entire school portal.</p><label>Temporary password<input type="password" minLength={8} value={userForm.password} onChange={e => setUserForm({...userForm, password:e.target.value})} required placeholder="At least 8 characters" /></label></>}
                <button className="submit-button" type="submit" disabled={userBusy}>{userBusy ? 'Creating account…' : 'Create account'} <UserPlus size={17} /></button>
              </form>
              {userNotice && <p className="notice" role="status">{userNotice}</p>}
              
              </div></details>
              <details className="collapsible-panel user-management-dropdown" name="admin-page-dropdowns"><summary className="collapsible-heading"><span><strong>Manage accounts</strong><small>View, edit, activate or deactivate school accounts ({users.length}).</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content">
              {editingStudentId && <form className="admin-panel stacked-admin-form" onSubmit={saveStudentDetails}><div className="panel-heading"><h3>Edit student details</h3><button className="refresh-button" type="button" onClick={()=>setEditingStudentId('')}>Cancel</button></div><label>Student full name<input value={studentEditForm.full_name} onChange={e=>setStudentEditForm(v=>({...v,full_name:e.target.value}))} required/></label><label>Email address<input type="email" value={studentEditForm.email} onChange={e=>setStudentEditForm(v=>({...v,email:e.target.value}))} required/></label><label>Admission number<input value={studentEditForm.admission_number} onChange={e=>setStudentEditForm(v=>({...v,admission_number:e.target.value}))}/></label><button className="submit-button" type="submit" disabled={userBusy}>{userBusy?'Saving…':'Save student details'}</button></form>}
              <div className="user-list-heading"><h2>Manage accounts</h2><span>{users.length} total</span></div><label className="teacher-student-picker">Search students<input type="search" value={adminStudentSearch} onChange={event=>setAdminStudentSearch(event.target.value)} placeholder="Enter student name or admission number"/></label>
              <div className="user-category-tabs">
                {[
                  ['active-students','Active students'],['inactive-students','Inactive students'],
                  ['active-teachers','Active teachers'],['inactive-teachers','Inactive teachers'],['admins','Administrators']
                ].map(([id,label]) => <button type="button" key={id} className={userCategory === id ? 'user-category-tab selected' : 'user-category-tab'} onClick={() => setUserCategory(id)}>{label}<span>{users.filter(u => id === 'admins' ? u.role === 'admin' : u.role === (id.includes('students') ? 'student' : 'teacher') && (u.is_active !== false) === id.startsWith('active')).length}</span></button>)}
              </div>
              {usersLoading ? <p className="empty-state">Loading accounts…</p> : (() => {
                const shownUsers = users
                  .filter(u => userCategory === 'admins' ? u.role === 'admin' : u.role === (userCategory.includes('students') ? 'student' : 'teacher') && (u.is_active !== false) === userCategory.startsWith('active'))
                  .filter(u => !adminStudentSearch.trim() || userCategory.includes('students') && (u.full_name + ' ' + (u.admission_number || '')).toLowerCase().includes(adminStudentSearch.trim().toLowerCase()))
                  .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', undefined, { sensitivity: 'base', numeric: true }));
                const alphabetGroups = shownUsers.reduce((groups, user) => {
                  const firstCharacter = (user.full_name || '').trim().charAt(0).toLocaleUpperCase();
                  const letter = /^[A-Z]$/.test(firstCharacter) ? firstCharacter : '#';
                  (groups[letter] ||= []).push(user);
                  return groups;
                }, {});
                const orderedLetters = Object.keys(alphabetGroups).sort((a, b) => a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b));
                return shownUsers.length ? <div className="user-letter-groups">{orderedLetters.map((letter, groupIndex) => <details className="collapsible-panel user-letter-group" name="user-letter-groups" key={letter} open={groupIndex === 0}><summary className="collapsible-heading"><span><strong>{letter === '#' ? 'Other names' : letter}</strong><small>{alphabetGroups[letter].length} {alphabetGroups[letter].length === 1 ? 'account' : 'accounts'}</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary><div className="collapsible-content"><div className="user-list">{alphabetGroups[letter].map(user => <article className="user-row" key={user.id}><div><strong>{user.full_name || 'Name not set'}</strong><span>{user.email || 'No email'}{user.admission_number ? ` · ${user.admission_number}` : ''}{user.staff_number ? ` · ${user.staff_number}` : ''}</span></div>{user.role === 'admin' ? <span className="role-chip">Administrator</span> : <div className="panel-heading">{user.role==='student'&&<button className="refresh-button" type="button" disabled={userBusy} onClick={()=>startEditStudent(user)}>Edit details</button>}{user.is_active === false ? <button className="refresh-button" type="button" disabled={userBusy} onClick={() => reactivateSchoolUser(user)}>Reactivate</button> : <button className="refresh-button" type="button" disabled={userBusy} onClick={() => deactivateSchoolUser(user)}><UserX size={15} /> Deactivate</button>}</div>}</article>)}</div></div></details>)}</div> : <p className="empty-state">No accounts in this section yet.</p>;
              })()}
              </div></details>
            </div> : section === 'subjects' && !isAdmin ? <div className="academic-management">
              <div className="admin-panel">
                <div className="panel-heading"><div><h2>My assigned class</h2><p>Select a student to manage their subject combination.</p></div><button className="refresh-button" type="button" onClick={() => loadTeacherWorkspace()} disabled={teacherWorkspaceBusy}><RefreshCw size={16}/> Refresh</button></div>
                {teacherRoster.length > 0 && <label className="teacher-student-picker">Student<select value={teacherStudentId} onChange={e=>loadTeacherWorkspace(e.target.value)}><option value="">Select student</option>{teacherRoster.map(row=><option key={row.enrollment_id} value={row.enrollment_id}>{row.student_name} · {row.class_name}{row.admission_number ? ' · '+row.admission_number : ''}</option>)}</select></label>}
                {teacherStudentId && (() => {
                  const student = teacherRoster.find(row=>row.enrollment_id===teacherStudentId);
                  if (!student) return null;
                  return <div className="teacher-student-workspace">
                    <div className="student-summary"><strong>{student.student_name}</strong><span>{student.class_name} · {student.school_section==='senior'?'Senior Secondary':student.school_section==='junior'?'Junior Secondary':'Primary'}{student.admission_number ? ' · '+student.admission_number : ''}</span></div>
                    {student.school_section === 'senior' ? <>
                      <h3>Senior subject selection</h3>
                      <p className="panel-subtext">Students choose their own Senior Secondary department and subjects. Once saved, only an administrator can approve a correction.</p>
                      <p><strong>Department:</strong> {seniorDepartments.find(dept => dept.value === student.department)?.label || student.department || 'Not selected yet'}</p>
                      <div className="simple-chip-list">{teacherSubjectOptions.filter(subject => teacherSelectedSubjects.includes(subject.id)).map(subject=><span className="simple-chip" key={subject.id}>{subject.name}</span>)}</div>
                    </> : <>
                      <h3>Subjects offered</h3><p className="panel-subtext">Every student in this school section automatically takes all subjects listed below.</p>
                      <div className="simple-chip-list">{teacherSubjectOptions.map(subject=><span className="simple-chip" key={subject.id}>{subject.name}</span>)}</div>
                    </>}
                  </div>;
                })()}
                {teacherWorkspaceBusy && <p className="empty-state">Loading class records…</p>}
                {teacherWorkspaceNotice && <p className="notice" role="status">{teacherWorkspaceNotice}</p>}
              </div>
            </div> : section === 'results' && !isAdmin ? <div className="academic-management">
              <div className="admin-panel">
                <div className="panel-heading"><div><h2>My class results</h2><p>Review the whole class score sheet. Previous terms remain view-only.</p></div><button className="refresh-button" type="button" onClick={()=>loadTeacherWorkspace()} disabled={teacherWorkspaceBusy}><RefreshCw size={16}/> Refresh</button></div>
                <div className="stacked-admin-form"><label>Term<select value={teacherTermId} onChange={e=>setTeacherTermId(e.target.value)}><option value="">Select term</option>{teacherTermOptions.map(t=><option key={t.id} value={t.id}>{t.session_name} — {t.name}{t.is_current?' · Current':' · Read only'}</option>)}</select></label></div>
                {!teacherCanEditTerm && teacherTermId && <p className="notice" role="status">This is a previous term. You can view its results, but editing scores, assessments and remarks is locked.</p>}
                {teacherRoster.length>0&&<details className="class-score-sheet collapsible-panel" name="teacher-results-dropdowns" open>
                  <summary className="collapsible-heading"><span><strong>Class score sheet</strong><small>{teacherClassScoreRows.length} students · Each row is one student</small></span><span className="accordion-indicator" aria-hidden="true">+</span></summary>
                  <div className="collapsible-content">
                    <p className="panel-subtext">Swipe horizontally inside the table to view all subjects. Subject cells show CA, Exam and Total. Overall percentage and class position are calculated when all applicable subject scores are complete.</p><button className="refresh-button" type="button" onClick={()=>printScoreListPdf({title:"BIRMENK Schools — Class Score List",className:teacherClassScoreRows[0]?.class_name||"Assigned class",sessionName:teacherTermOptions.find(t=>t.id===teacherTermId)?.session_name||"",termName:teacherTermOptions.find(t=>t.id===teacherTermId)?.name||"",rows:teacherClassScoreRows,subjects:teacherClassSubjectColumns})}>Download score list (PDF)</button>
                    <div className="admin-panel score-import-panel">
                      <h3>Upload one Excel score sheet</h3>
                      <p className="panel-subtext">One row per student, with CA and Exam columns for every subject available in this class score sheet.</p>
                      <div className="stacked-admin-form">
                        <button className="refresh-button" type="button" disabled={!teacherClassScoreRows.length} onClick={()=>makeScoreImportTemplate(teacherClassScoreRows,teacherClassSubjectColumns,teacherClassScoreRows[0]?.class_name)}>Download class Excel template</button>
                        <label>Completed class Excel file<input type="file" accept=".xlsx,.xls" onChange={event=>readScoreImportFile(event.target.files?.[0],teacherClassScoreRows,teacherClassSubjectColumns)}/></label>
                      </div>
                      {scoreImportFileName&&<p className="panel-subtext">File: {scoreImportFileName} · {scoreImportRows.length} matched students · {scoreImportErrors.length} errors</p>}
                      {scoreImportErrors.length>0&&<ul className="import-error-list">{scoreImportErrors.map((error,index)=><li key={index}>{error}</li>)}</ul>}
                      {scoreImportNotice&&<p className="notice" role="status">{scoreImportNotice}</p>}
                      <button className="submit-button" type="button" disabled={scoreImportBusy||!scoreImportRows.length||scoreImportErrors.length>0} onClick={()=>confirmScoreImport('teacher')}>{scoreImportBusy?'Importing scores…':'Confirm and import all scores'}</button>
                    </div>
                      {scoreImportFileName&&<p className="panel-subtext">File: {scoreImportFileName} · {scoreImportRows.length} matched rows · {scoreImportErrors.length} errors</p>}
                      {scoreImportErrors.length>0&&<ul className="import-error-list">{scoreImportErrors.map((error,index)=><li key={index}>{error}</li>)}</ul>}
                      {scoreImportRows.length>0&&scoreImportErrors.length===0&&<p className="panel-subtext">Ready to import {scoreImportRows.length} matched student records. Existing scores may be replaced after confirmation.</p>}
                      {scoreImportNotice&&<p className="notice" role="status">{scoreImportNotice}</p>}
                      <button className="submit-button" type="button" disabled={scoreImportBusy||!scoreImportSubjectId||!scoreImportRows.length||scoreImportErrors.length>0} onClick={()=>confirmScoreImport('teacher')}>{scoreImportBusy?'Importing scores…':'Confirm and import scores'}</button>
                    </div>
                    {teacherClassScoresBusy ? <p className="empty-state">Loading class scores…</p> : teacherClassScoreRows.length ? <div className="results-roster-table score-sheet-scroll"><table className="score-matrix"><thead><tr><th className="student-name-column">Student</th><th>Admission no.</th><th>Overall %</th><th>Class position</th>{teacherClassSubjectColumns.map(subject=><th key={subject.id}>{subject.name}<small>CA / Exam / Total / Grade</small></th>)}</tr></thead><tbody>{teacherClassScoreRows.map(row=><tr key={row.enrollment_id} className={teacherStudentId===row.enrollment_id?'selected-result-row':''} onClick={async()=>{await loadTeacherWorkspace(row.enrollment_id);setTeacherScoreSubjectId('');setTeacherScoreForm({ca:'',exam:''});}}><td className="student-name-column"><button className="student-row-link" type="button" onClick={async event=>{event.stopPropagation();await loadTeacherWorkspace(row.enrollment_id);setTeacherScoreSubjectId('');setTeacherScoreForm({ca:'',exam:''});}}>{row.student_name}</button></td><td>{row.admission_number||'—'}</td><td>{row.overallPercentage == null ? 'Pending' : row.overallPercentage.toFixed(2) + '%'}</td><td>{row.classPosition ? row.classPosition : 'Pending'}</td>{teacherClassSubjectColumns.map(subject=>{const result=row.scores[subject.id];const offered=row.offeredSubjectIds.includes(subject.id);if(!offered)return <td key={subject.id} className="not-offered-cell">—</td>;if(!result)return <td key={subject.id} className="pending-score-cell">—</td>;const ca=result.ca_score;const exam=result.exam_score;const total=ca!==null&&ca!==undefined&&exam!==null&&exam!==undefined?Number(ca)+Number(exam):null;return <td key={subject.id}><span className="score-cell-values">{ca??'–'} / {exam??'–'} / <strong>{total===null?'–':total}</strong> / <strong>{getAutomaticGrade(total)}</strong></span></td>;})}</tr>)}</tbody></table></div> : <p className="empty-state">No students are available for this term.</p>}
                  </div>
                </details>}
                {teacherStudentId&&teacherRoster.some(x=>x.enrollment_id===teacherStudentId)&&<div className="admin-panel result-detail-panel">
                  <div className="panel-heading"><div><h2>{teacherRoster.find(x=>x.enrollment_id===teacherStudentId)?.student_name}</h2><p>{teacherRoster.find(x=>x.enrollment_id===teacherStudentId)?.class_name}</p></div><button className="refresh-button" type="button" onClick={()=>setTeacherStudentId('')}>Back to class list</button></div>
                  <div className="stacked-admin-form"><label>Subject<select disabled={!teacherCanEditTerm} value={teacherScoreSubjectId} onChange={async e=>{const id=e.target.value;setTeacherScoreSubjectId(id);setTeacherScoreForm({ca:'',exam:''});if(!id||!teacherTermId)return;const {data,error}=await supabase.from('results').select('ca_score,exam_score').eq('enrollment_id',teacherStudentId).eq('subject_id',id).eq('term_id',teacherTermId).maybeSingle();if(error){setTeacherWorkspaceNotice(error.message);return;}setTeacherScoreForm({ca:data?.ca_score??'',exam:data?.exam_score??''});}}><option value="">Select subject</option>{teacherSubjectOptions.filter(x=>teacherSelectedSubjects.includes(x.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
                    <label>Test / CA score (0–40)<input disabled={!teacherCanEditTerm} type="number" min="0" max="40" step="0.5" value={teacherScoreForm.ca} onChange={e=>setTeacherScoreForm(v=>({...v,ca:e.target.value}))}/></label>
                    <label>Exam score (0–60)<input disabled={!teacherCanEditTerm} type="number" min="0" max="60" step="0.5" value={teacherScoreForm.exam} onChange={e=>setTeacherScoreForm(v=>({...v,exam:e.target.value}))}/></label>
                  </div>
                  <button className="submit-button" type="button" disabled={!teacherCanEditTerm||teacherScoreBusy||!teacherScoreSubjectId||!teacherTermId} onClick={async()=>{const ca=teacherScoreForm.ca===''?null:Number(teacherScoreForm.ca);const exam=teacherScoreForm.exam===''?null:Number(teacherScoreForm.exam);if(ca!==null&&(!Number.isFinite(ca)||ca<0||ca>40)){setTeacherWorkspaceNotice('Test / CA scores must be between 0 and 40.');return;}if(exam!==null&&(!Number.isFinite(exam)||exam<0||exam>60)){setTeacherWorkspaceNotice('Exam scores must be between 0 and 60.');return;}setTeacherScoreBusy(true);setTeacherWorkspaceNotice('');try{const {error}=await supabase.from('results').upsert({enrollment_id:teacherStudentId,subject_id:teacherScoreSubjectId,term_id:teacherTermId,ca_score:ca,exam_score:exam,entered_by:profile.id,status:'draft'},{onConflict:'enrollment_id,subject_id,term_id'});if(error)throw error;setTeacherWorkspaceNotice('Scores saved successfully.');setTeacherRoster(rows=>[...rows]);}catch(error){setTeacherWorkspaceNotice(error?.message||'Could not save these scores.');}finally{setTeacherScoreBusy(false);}}} >{teacherScoreBusy?'Saving…':'Save scores'}</button>
                  <div className="admin-panel teacher-assessment-panel">
                    <h3>Attendance</h3>
                    <div className="stacked-admin-form">
                      <label>Days school opened<input disabled={!teacherCanEditTerm} type="number" min="0" step="1" value={teacherDaysOpened} onChange={e=>setTeacherDaysOpened(e.target.value)} placeholder="Enter total school days" /></label>
                      <label>Days attended by student<input disabled={!teacherCanEditTerm} type="number" min="0" max={teacherDaysOpened === '' ? undefined : Number(teacherDaysOpened)} step="1" value={teacherDaysAttended} onChange={e=>setTeacherDaysAttended(e.target.value)} placeholder="Enter days attended" /></label>
                    </div>
                    <h3>Psychomotor assessment</h3><p className="panel-subtext">Score each trait from 1 (lowest) to 5 (highest).</p>
                    <div className="stacked-admin-form">{psychomotorTraits.map(trait=><label key={trait}>{trait}<select disabled={!teacherCanEditTerm} value={teacherPsychomotor[trait]} onChange={e=>setTeacherPsychomotor(v=>({...v,[trait]:e.target.value}))}><option value="">Select score</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n}</option>)}</select></label>)}</div>
                    <h3>Affective behaviour</h3>
                    <div className="stacked-admin-form">{affectiveTraits.map(trait=><label key={trait}>{trait}<select disabled={!teacherCanEditTerm} value={teacherAffective[trait]} onChange={e=>setTeacherAffective(v=>({...v,[trait]:e.target.value}))}><option value="">Select score</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n}</option>)}</select></label>)}</div>
                    <label>Class teacher's remark<textarea disabled={!teacherCanEditTerm} rows="3" value={teacherRemark} onChange={e=>setTeacherRemark(e.target.value)} placeholder="Enter your remark for this student" /></label>
                    <p className="panel-subtext">Class teacher: <strong>{profile.full_name || 'Teacher'}</strong></p>
                    <button className="submit-button" type="button" disabled={!teacherCanEditTerm||teacherReportBusy||!teacherTermId} onClick={saveTeacherReportDetails}>{teacherReportBusy?'Saving…':'Save report-card details'}</button>
                  </div>
                </div>}
                {teacherWorkspaceBusy&&<p className="empty-state">Loading class records…</p>}{teacherWorkspaceNotice&&<p className="notice" role="status">{teacherWorkspaceNotice}</p>}
              </div>
            </div> : <div className="admin-panel"><p className="empty-state">This section is not connected yet. The next development step will add its database actions.</p></div>}
          </>}
        </section>
      </main>
    );
  }

  return (
    <main className="login-page">
      <div className="photo-backdrop" aria-hidden="true"><div className="login-photo login-photo-one" /><div className="login-photo login-photo-two" /><div className="campus-shape shape-one" /><div className="campus-shape shape-two" /><div className="campus-shape shape-three" /></div>
      <header className="topbar login-topbar"><img className="school-logo login-school-logo" src="/birmenk-logo.PNG" alt="BIRMENK Schools logo" /><div className="brand-copy"><span className="brand-name">BIRMENK SCHOOLS</span><span className="brand-subtitle">RESULTS PORTAL</span></div></header>
      <section className="login-layout">
        <div className="welcome-copy"><span className="eyebrow"><span /> YOUR LEARNING JOURNEY, CLEARLY TRACKED</span><h1>Every result tells a story.</h1><p>Welcome to the BIRMENK Schools Results Portal. Sign in to access academic progress, performance and school updates.</p><div className="trust-note"><ShieldCheck size={17} /> A secure portal for the BIRMENK school community</div></div>
        <section className="login-card">
          {passwordRecoveryMode ? <>
            <div className="card-heading"><h2>Set a new password</h2><p>Choose a new password for your BIRMENK Schools account.</p></div>
            <form onSubmit={handlePasswordUpdate}>
              <label htmlFor="recovery-password">New password</label>
              <input id="recovery-password" type="password" autoComplete="new-password" minLength={8} value={recoveryPassword} onChange={e => setRecoveryPassword(e.target.value)} required placeholder="At least 8 characters" />
              <label htmlFor="recovery-password-confirm">Confirm new password</label>
              <input id="recovery-password-confirm" type="password" autoComplete="new-password" minLength={8} value={recoveryPasswordConfirm} onChange={e => setRecoveryPasswordConfirm(e.target.value)} required placeholder="Enter the new password again" />
              <button className="submit-button" type="submit" disabled={loading}>{loading ? 'Updating password…' : 'Update password'}</button>
              {notice && <p className="notice" role="status">{notice}</p>}
            </form>
          </> : <>
            <div className="card-heading"><h2>Welcome back</h2><p>Sign in to continue to your account</p></div>
            <div className="role-switch" aria-label="Choose account type">{roles.map(item => <button key={item} type="button" className={role === item ? 'role active' : 'role'} onClick={() => { setRole(item); setNotice(''); }}>{item}</button>)}</div>
            <form onSubmit={handleSubmit}><label htmlFor="email">Email address</label><input id="email" type="email" autoComplete="username" placeholder="Enter your email address" value={email} onChange={e => setEmail(e.target.value)} required />
              <div className="password-label"><label htmlFor="password">Password</label><button className="text-button" type="button" disabled={loading} onClick={handleForgotPassword}>Forgot password?</button></div>
              <div className="password-wrap"><input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)} required /><button className="eye-button" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></div>
              <button className="submit-button" type="submit" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'} {!loading && <ArrowRight size={18} />}</button>{notice && <p className="notice" role="status">{notice}</p>}
            </form><p className="help-text">Having trouble signing in? Contact your school administrator.</p>
          </>}
        </section>
      </section>
      <section className="public-school-info" aria-labelledby="public-school-info-title">
        <div className="public-school-info-inner">
          <span className="public-info-kicker">BIRMENK SCHOOLS</span>
          <h2 id="public-school-info-title">Birmenk Schools Results Portal</h2>
          <p className="public-info-lead">The official online results portal for the Birmenk Schools community. Students and teachers can securely access the academic tools provided for their school roles.</p>
          <div className="public-info-grid">
            <article>
              <h3>For students</h3>
              <p>Sign in to view published continuous assessment scores, access examination results with your result access code, review your subjects and read school announcements.</p>
            </article>
            <article>
              <h3>For teachers</h3>
              <p>Authorised teachers can manage assigned class records, enter assessment scores and complete student report-card information.</p>
            </article>
            <article>
              <h3>For school administrators</h3>
              <p>Authorised administrators can manage student and teacher accounts, classes, subjects, academic sessions, enrolments and result publication.</p>
            </article>
          </div>
          <section className="public-info-grid" aria-label="School locations and contact details">
            <article>
              <h3>Primary School Address</h3>
              <p>Funmi Precious Street, Victory Estate, Econet Bus Stop, Off Lafenwa Itele, Ota, Ogun State, Nigeria.</p>
            </article>
            <article>
              <h3>College Address</h3>
              <p>Deacon Babalola Street, Victory Estate, Off Lafenwa/Itele Road, Econet Bus Stop, Ayetoro Itele, Ota, Ogun State, Nigeria.</p>
            </article>
            <article>
              <h3>Contact Birmenk Schools</h3>
              <p>Telephone: <a href="tel:+2349154615928">09154615928</a> · <a href="tel:+2348166017761">08166017761</a></p>
              <p>Email: <a href="mailto:birmenkschools@gmail.com">birmenkschools@gmail.com</a></p>
            </article>
          </section>
          <p className="public-info-signin">Use the secure sign-in panel above to continue to the Birmenk Schools portal.</p>
        </div>
      </section>
      <footer className="page-footer"><span>© {new Date().getFullYear()} BIRMENK Schools</span><span>Learning • Growth • Excellence</span></footer>
    </main>
  );
}
