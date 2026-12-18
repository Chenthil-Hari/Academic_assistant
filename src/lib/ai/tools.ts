import connectToDatabase from "@/lib/db/connection";
import { Subject } from "@/lib/db/models/Subject";
import { Timetable } from "@/lib/db/models/Timetable";
import { Attendance } from "@/lib/db/models/Attendance";
import { AcademicEvent } from "@/lib/db/models/AcademicEvent";
import { User } from "@/lib/db/models/User";
import {
  calculateSubjectMetrics,
  calculateOverallMetrics,
  calculateClassesNeeded,
  calculateMaxClassesCanMiss,
  calculateSemesterPredictions,
} from "@/lib/attendance/calculations";
import mongoose from "mongoose";

export const AI_TOOLS_DEFINITIONS = [
  {
    type: "function" as const,
    function: {
      name: "get_user_profile",
      description: "Retrieve the student's personal profile, identity, and account details from the website, including full name, email, college/university, department/branch, current semester, roll number, target attendance percentage, and notification preferences (Telegram, Web Push, daily check-in time).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_academic_dashboard_overview",
      description: "Retrieve a complete 360-degree summary of all student details and academic information from the website: student profile (name, roll no, college, branch, semester), overall attendance and status, enrolled subjects count, today's schedule, uploaded documents, and upcoming events.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_enrolled_subjects",
      description: "Retrieve all registered/enrolled subjects for the student, including course codes, names, credits, faculty/instructors, minimum attendance thresholds, and total credits.",
      parameters: {
        type: "object",
        properties: {
          subjectCodeOrName: {
            type: "string",
            description: "Optional subject code or name to look up a specific subject.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_schedule_for_day",
      description: "Get the student's class schedule for any specific day of the week ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday') or relative day ('today', 'tomorrow', 'yesterday') or exact date ('YYYY-MM-DD'). Shows class times, subject codes, rooms, and whether it's a holiday.",
      parameters: {
        type: "object",
        properties: {
          dayOrDate: {
            type: "string",
            description: "The day to check: 'today', 'tomorrow', 'yesterday', a day of week like 'Monday', 'Friday', or an ISO date 'YYYY-MM-DD'. Defaults to 'today'.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_today_schedule",
      description: "Get the authenticated user's classes scheduled for today (or specified day/date), including times, subjects, rooms, current running class, and next class.",
      parameters: {
        type: "object",
        properties: {
          dayOrDate: {
            type: "string",
            description: "Optional day of week ('Monday', etc.) or 'today', 'tomorrow', 'yesterday'. Defaults to 'today'.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_subject_attendance",
      description: "Get attendance statistics (percentage, conducted, attended, absent, safe/warning status) for a specific subject or all subjects.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: {
            type: "string",
            description: "Subject code or name (e.g., 'DBMS', 'CS101', 'Math'). If omitted, returns all subjects.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "calculate_bunk_and_targets",
      description: "Calculate how many classes a user can safely miss or how many they must attend to reach a target attendance percentage.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: {
            type: "string",
            description: "Subject code or name. If omitted, calculates for overall attendance.",
          },
          targetPercentage: {
            type: "number",
            description: "Target attendance percentage (e.g. 75, 80). If omitted, uses user's configured target.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_lowest_attendance_subject",
      description: "Identify the subject that currently has the lowest attendance percentage.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_upcoming_academic_events",
      description: "Retrieve upcoming exams, assignment deadlines, holidays (e.g. Pongal, Diwali, National Holidays), or search for a specific holiday/exam by name.",
      parameters: {
        type: "object",
        properties: {
          searchTerm: {
            type: "string",
            description: "Keyword or holiday name to search for (e.g. 'Pongal', 'Diwali', 'Midterm', 'Semester End', 'Christmas').",
          },
          daysAhead: {
            type: "number",
            description: "Number of days in future to look for events (default 180).",
          },
          eventType: {
            type: "string",
            enum: ["Exam", "Assignment", "Holiday", "Event", "All"],
            description: "Filter by type of event.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_weekly_timetable",
      description: "Retrieve the full weekly timetable schedule of classes for all days (Monday through Saturday).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "predict_semester_attendance",
      description: "Predict end-of-semester attendance by cross-referencing current attendance, weekly timetable slots, and remaining academic calendar days & holidays. Calculates maximum achievable percentage if student attends 100% of remaining classes, minimum percentage if 0% attended, and how many remaining classes must be attended or can safely be missed.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: {
            type: "string",
            description: "Optional subject code or name (e.g. 'DBMS', 'CN') to predict for a specific subject. If omitted, predicts for all subjects and overall attendance.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "simulate_leave_impact",
      description: "Simulate taking leave (being absent for all scheduled classes) on a specific date or day of the week (e.g. '2026-12-31', '31st December 2026', 'Thursday', 'tomorrow'). Returns the exact subjects scheduled on that day, whether it is a holiday, and each affected subject's + overall attendance percentage before and after taking leave.",
      parameters: {
        type: "object",
        properties: {
          dateOrDay: {
            type: "string",
            description: "The date or day of the week to simulate leave for, e.g. '2026-12-31', '31st December 2026', 'Thursday', 'tomorrow'.",
          },
        },
        required: ["dateOrDay"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_uploaded_document_details",
      description: "Retrieve details and raw text extracted from the user's uploaded academic PDFs (timetables, academic calendars, syllabus), including filenames, detected subjects, and schedule content.",
      parameters: {
        type: "object",
        properties: {
          documentType: {
            type: "string",
            enum: ["timetable_pdf", "academic_calendar_pdf", "all"],
            description: "Optional filter for type of uploaded document.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_attendance_history_or_records",
      description: "Retrieve specific attendance log records, check-in history, or check attendance for a particular date ('today', 'yesterday', or specific date) or subject.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: {
            type: "string",
            description: "Filter by subject code or name.",
          },
          date: {
            type: "string",
            description: "Filter by date: 'today', 'yesterday', or 'YYYY-MM-DD'.",
          },
          status: {
            type: "string",
            enum: ["Attended", "Absent", "Cancelled", "Pending", "All"],
            description: "Filter by attendance status.",
          },
          limit: {
            type: "number",
            description: "Max number of records to return (default 20).",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "mark_attendance_checkin",
      description: "Perform daily check-in or mark classes for today as Attended or Absent. Actions: 'mark_all_attended', 'mark_all_absent', or 'get_checkin_status'.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["mark_all_attended", "mark_all_absent", "get_checkin_status"],
            description: "Action to perform for today's classes.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "mark_subject_attendance",
      description: "Mark a specific subject's class as Attended (present), Absent, Duty Leave, or Cancelled for today, yesterday, or a specific date (e.g. 'mark me present for Compiler Design today').",
      parameters: {
        type: "object",
        properties: {
          subjectQuery: {
            type: "string",
            description: "Subject name or code (e.g. 'Compiler Design', 'DBMS', '23CS301').",
          },
          status: {
            type: "string",
            enum: ["Attended", "Absent", "Cancelled"],
            description: "Attendance status to set ('Attended' for present, 'Absent' for absent, 'Cancelled' if class was cancelled).",
          },
          dateOrDay: {
            type: "string",
            description: "Optional date or day (e.g. 'today', 'yesterday', 'Monday', '2026-12-02'). Defaults to 'today'.",
          },
        },
        required: ["subjectQuery", "status"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_gate_study_schedule_today",
      description: "Retrieve the student's scheduled GATE 2027 study plan for today, including subjects to watch, time slots, planned lecture hours, and remaining videos to watch today (under the 10h/day cap).",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_gate_workload_and_deadline_status",
      description: "Check if the student is on track for the GATE 2027 Phase 1 deadline (December 31, 2026), including total remaining lecture hours, completed videos, available study capacity, daily required hours, and mathematical feasibility gap.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_gate_subject_breakdown",
      description: "Retrieve subject-by-subject GATE CSE preparation progress, remaining videos, hours, priority tier (High/Medium/Low), and completion percentages.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: {
            type: "string",
            description: "Optional specific GATE subject code or name (e.g. 'ALGO', 'OS', 'DBMS', 'CN').",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_gate_weekly_study_report",
      description: "Generate a weekly performance report for GATE preparation: total hours studied this week, adherence percentage against the 10h/day target, subjects falling behind, and recommendations.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "reschedule_gate_missed_lectures",
      description: "Reschedule missed or unfinished GATE study hours into upcoming study buffers without exceeding the 10-hour daily study limit.",
      parameters: {
        type: "object",
        properties: {
          missedHours: {
            type: "number",
            description: "Number of missed hours to reschedule (default 2.0).",
          },
          subjectNameOrCode: {
            type: "string",
            description: "Optional subject that was missed.",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_gate_pyq_and_mistakes",
      description: "Retrieve GATE Previous Year Questions (PYQ) practice stats, topic-wise accuracy %, questions solved, and unreviewed entries from the Mistake Notebook.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "log_gate_study_progress",
      description: "Record completed GATE study hours, video lectures, and covered topics in the study tracker. Automatically deducts completed videos from the remaining workload.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: {
            type: "string",
            description: "Name or code of the GATE subject studied (e.g. 'Algorithms', 'DBMS', 'OS', 'Digital Logic', etc.). If omitted, applies to the highest priority active subject.",
          },
          hoursStudied: {
            type: "number",
            description: "Effective hours studied (e.g. 10.0, 4.0, 2.5).",
          },
          videosCompleted: {
            type: "number",
            description: "Number of lecture videos completed. If omitted, calculated from hours studied and subject average duration.",
          },
          topicsCovered: {
            type: "string",
            description: "Topics or chapter covered during this study session.",
          },
          notes: {
            type: "string",
            description: "Personal notes or remarks about this session.",
          },
        },
        required: ["hoursStudied"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "add_gate_mistake",
      description: "Log a conceptual misunderstanding, calculation trap, or tricky problem into the GATE Mistake Notebook for active recall and revision.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: {
            type: "string",
            description: "Subject name or code (e.g. 'Algorithms', 'Computer Networks').",
          },
          topic: {
            type: "string",
            description: "Specific topic or question context.",
          },
          myMistake: {
            type: "string",
            description: "What mistake was made or misunderstanding occurred.",
          },
          correctConcept: {
            type: "string",
            description: "The correct concept, formula, or approach to remember.",
          },
          gateYear: {
            type: "number",
            description: "Optional GATE paper year (e.g. 2023).",
          },
        },
        required: ["topic", "myMistake", "correctConcept"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "log_gate_pyq_practice",
      description: "Record a completed GATE Previous Year Questions (PYQ) practice session, tracking accuracy %, time taken, and difficulty.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: {
            type: "string",
            description: "Subject name or code (e.g. 'Operating Systems', 'DBMS').",
          },
          topic: {
            type: "string",
            description: "Topic of the PYQ set.",
          },
          questionsAttempted: {
            type: "number",
            description: "Total number of PYQ questions attempted.",
          },
          correctAnswers: {
            type: "number",
            description: "Number of correct answers.",
          },
          timeTakenMinutes: {
            type: "number",
            description: "Time taken in minutes.",
          },
          difficulty: {
            type: "string",
            enum: ["Easy", "Medium", "Hard"],
            description: "Difficulty level of the problem set.",
          },
        },
        required: ["subjectNameOrCode", "topic", "questionsAttempted", "correctAnswers"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "update_gate_user_settings",
      description: "Configure GATE preparation constraints: daily study hours (up to 20), study days per week, playback speed (0.5x - 3.0x), or deadline.",
      parameters: {
        type: "object",
        properties: {
          dailyStudyHours: {
            type: "number",
            description: "Target daily effective study hours (e.g. 10, 11, 12).",
          },
          playbackSpeed: {
            type: "number",
            description: "Lecture playback speed multiplier (e.g. 1.25, 1.5, 1.75).",
          },
          phase1Deadline: {
            type: "string",
            description: "Target deadline date for Phase 1 completion (YYYY-MM-DD).",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "add_academic_calendar_event",
      description: "Add an exam, assignment deadline, holiday, or academic event to the user's academic calendar.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Event title (e.g. 'Operating Systems Endsem Exam', 'DBMS Project Submission').",
          },
          date: {
            type: "string",
            description: "Date of the event (YYYY-MM-DD).",
          },
          type: {
            type: "string",
            enum: ["Exam", "Assignment", "Holiday", "Other"],
            description: "Type of event.",
          },
          description: {
            type: "string",
            description: "Optional description or notes about the event.",
          },
          subjectCodeOrName: {
            type: "string",
            description: "Optional associated subject code or name.",
          },
        },
        required: ["title", "date", "type"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "update_academic_profile_or_gpa",
      description: "Update the student's CGPA, semester-wise SGPA, target attendance percentage, current semester, college, branch, or roll number.",
      parameters: {
        type: "object",
        properties: {
          cgpa: { type: "number", description: "Overall CGPA (0 to 10)." },
          semesterNumber: { type: "number", description: "Semester number (1 to 12) for updating SGPA." },
          sgpa: { type: "number", description: "SGPA for semesterNumber (0 to 10)." },
          targetAttendancePercentage: { type: "number", description: "Target attendance % (50 to 100)." },
          currentSemester: { type: "number", description: "Current active semester (1 to 12)." },
          college: { type: "string" },
          branch: { type: "string" },
          rollNumber: { type: "string" },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "update_subject_credits_or_threshold",
      description: "Update an enrolled subject's credits (e.g. 1, 2, 3, 4, 5), minimum attendance threshold %, or faculty name.",
      parameters: {
        type: "object",
        properties: {
          subjectNameOrCode: { type: "string", description: "Subject code or name (e.g. '23CSE312', 'Distributed Systems')." },
          credit: { type: "number", description: "Updated credits (0 to 12)." },
          minAttendanceThreshold: { type: "number", description: "Updated minimum attendance % (50 to 100)." },
          faculty: { type: "string", description: "Updated faculty name." },
        },
        required: ["subjectNameOrCode"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_jarvis_daily_briefing",
      description: "Generate an executive J.A.R.V.I.S.-style daily briefing combining live IST time, today's classes, overall attendance, at-risk subjects, CGPA/SGPA, upcoming 7-day events/holidays, and exam planner status.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "set_phone_alarm",
      description: "Set an alarm on the student's linked Android phone via J.A.R.V.I.S. companion app (e.g. 'Set an alarm for 6:30 AM to revise DBMS').",
      parameters: {
        type: "object",
        properties: {
          hour: { type: "number", description: "Hour in 24-hour format (0 to 23)." },
          minute: { type: "number", description: "Minute (0 to 59)." },
          label: { type: "string", description: "Alarm label/message." },
        },
        required: ["hour", "minute"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "open_phone_app",
      description: "Open an installed app on the student's linked Android phone (e.g. WhatsApp, YouTube, Spotify, Chrome, Gmail, Camera, Settings, Maps).",
      parameters: {
        type: "object",
        properties: {
          appName: { type: "string", description: "Name of the app to open (e.g. 'WhatsApp', 'YouTube')." },
        },
        required: ["appName"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "make_phone_call",
      description: "Place a SIM phone call from the student's linked Android phone to a phone number or contact name (e.g. 'Call Amma', 'Call 9876543210').",
      parameters: {
        type: "object",
        properties: {
          target: { type: "string", description: "Phone number or contact name to call." },
        },
        required: ["target"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "send_whatsapp_message",
      description: "Open WhatsApp directly to a contact or phone number with a pre-filled message ready to send (e.g. 'Send good night message to Mom on WhatsApp').",
      parameters: {
        type: "object",
        properties: {
          target: { type: "string", description: "Contact name or phone number." },
          message: { type: "string", description: "Message text to pre-fill." },
        },
        required: ["target", "message"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "toggle_flashlight",
      description: "Turn the Android phone's flashlight / torch ON or OFF.",
      parameters: {
        type: "object",
        properties: {
          enabled: { type: "boolean", description: "true to turn flashlight ON, false to turn OFF." },
        },
        required: ["enabled"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "navigate_maps",
      description: "Open Google Maps navigation or search for a destination/place on the Android phone (e.g. 'Navigate to Airport', 'Directions to Amrita').",
      parameters: {
        type: "object",
        properties: {
          destination: { type: "string", description: "Place, address, or destination name." },
        },
        required: ["destination"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "search_web_or_youtube",
      description: "Search Google Web or YouTube on the Android phone (e.g. 'Search DBMS on YouTube', 'Google GATE 2027 syllabus').",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query." },
          platform: { type: "string", enum: ["web", "youtube"], description: "Target platform: 'youtube' or 'web'." },
        },
        required: ["query", "platform"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "play_music_or_media",
      description: "Play a song, artist, or playlist on Spotify, YouTube Music, or default media player (e.g. 'Play Believer on Spotify').",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Song, artist, or playlist name." },
          app: { type: "string", description: "Optional preferred app (e.g. 'spotify', 'youtube music')." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "open_camera",
      description: "Open the Android phone's Camera in photo or video mode.",
      parameters: {
        type: "object",
        properties: {
          mode: { type: "string", enum: ["photo", "video"], description: "Camera mode: 'photo' or 'video'." },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "set_phone_timer",
      description: "Set a countdown timer on the Android phone (e.g. 'Set a 25 minute study timer' -> 1500 seconds).",
      parameters: {
        type: "object",
        properties: {
          seconds: { type: "number", description: "Duration of the timer in seconds (e.g., 1500 for 25 minutes)." },
          label: { type: "string", description: "Optional timer label (e.g., 'Study Session', 'Pomodoro')." },
        },
        required: ["seconds"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "open_local_file",
      description: "Search the phone's Downloads folder by keyword and open a matching video (.mp4, .mkv), PDF (.pdf), or document.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keyword(s) from the filename (e.g., 'compiler design', 'dbms notes')." },
          fileType: { type: "string", enum: ["video", "pdf", "any"], description: "File type filter: 'video', 'pdf', or 'any'." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "control_device_setting",
      description: "Toggle Do Not Disturb (DND) or open Quick Settings panels for Wi-Fi, Bluetooth, Volume, or Brightness on the Android phone.",
      parameters: {
        type: "object",
        properties: {
          setting: { type: "string", enum: ["dnd", "wifi", "bluetooth", "volume", "brightness"], description: "Target setting." },
          state: { type: "string", enum: ["on", "off", "open"], description: "Desired state ('on'/'off' for DND, 'open' for settings panels)." },
        },
        required: ["setting"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "control_laptop",
      description: "Control Hari's connected Windows laptop or check its live status/battery (e.g. 'open VS Code on my laptop', 'lock my laptop', 'mute my laptop', 'open youtube.com on my laptop', 'what is my laptop battery').",
      parameters: {
        type: "object",
        properties: {
          command: {
            type: "string",
            enum: [
              "status",
              "open_app",
              "open_url",
              "lock",
              "sleep",
              "shutdown",
              "restart",
              "mute",
              "volume_up",
              "volume_down",
              "media_play_pause",
              "media_next",
              "media_prev",
              "clipboard_set",
            ],
            description: "Laptop command to run.",
          },
          target: { type: "string", description: "App name (e.g. 'vscode', 'chrome', 'notepad') or URL to open." },
          value: { type: "string", description: "Optional value (e.g. volume level 0-100)." },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "read_notifications",
      description: "Read recent incoming phone notifications aloud on the Android device (optionally filtered by app name like WhatsApp).",
      parameters: {
        type: "object",
        properties: {
          filterApp: { type: "string", description: "Optional app name filter (e.g. 'whatsapp', 'telegram')." },
        },
      },
    },
  },
];

function resolveTargetDateAndDay(input?: string): {
  targetDate: Date;
  dayOfWeek: number;
  dayName: string;
  isToday: boolean;
  dateStr: string;
} {
  const istOffset = 5.5 * 60 * 60 * 1000;
  const nowUtc = new Date();
  const todayIst = new Date(nowUtc.getTime() + istOffset);
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const todayStr = todayIst.toISOString().split("T")[0];

  if (!input || input.trim().toLowerCase() === "today") {
    return {
      targetDate: todayIst,
      dayOfWeek: todayIst.getUTCDay(),
      dayName: dayNames[todayIst.getUTCDay()],
      isToday: true,
      dateStr: todayStr,
    };
  }

  const clean = input.trim().toLowerCase();
  if (clean === "tomorrow") {
    const tomorrowIst = new Date(todayIst.getTime() + 24 * 60 * 60 * 1000);
    return {
      targetDate: tomorrowIst,
      dayOfWeek: tomorrowIst.getUTCDay(),
      dayName: dayNames[tomorrowIst.getUTCDay()],
      isToday: false,
      dateStr: tomorrowIst.toISOString().split("T")[0],
    };
  }

  if (clean === "yesterday") {
    const yesterdayIst = new Date(todayIst.getTime() - 24 * 60 * 60 * 1000);
    return {
      targetDate: yesterdayIst,
      dayOfWeek: yesterdayIst.getUTCDay(),
      dayName: dayNames[yesterdayIst.getUTCDay()],
      isToday: false,
      dateStr: yesterdayIst.toISOString().split("T")[0],
    };
  }

  const dayIdx = dayNames.findIndex((d) => d.toLowerCase() === clean);
  if (dayIdx !== -1) {
    let daysToAdd = (dayIdx - todayIst.getUTCDay() + 7) % 7;
    const resolvedDate = new Date(todayIst.getTime() + daysToAdd * 24 * 60 * 60 * 1000);
    return {
      targetDate: resolvedDate,
      dayOfWeek: dayIdx,
      dayName: dayNames[dayIdx],
      isToday: daysToAdd === 0,
      dateStr: resolvedDate.toISOString().split("T")[0],
    };
  }

  const parsed = new Date(input);
  if (!isNaN(parsed.getTime())) {
    const parsedIst = new Date(parsed.getTime() + istOffset);
    const pStr = parsedIst.toISOString().split("T")[0];
    return {
      targetDate: parsedIst,
      dayOfWeek: parsedIst.getUTCDay(),
      dayName: dayNames[parsedIst.getUTCDay()],
      isToday: pStr === todayStr,
      dateStr: pStr,
    };
  }

  return {
    targetDate: todayIst,
    dayOfWeek: todayIst.getUTCDay(),
    dayName: dayNames[todayIst.getUTCDay()],
    isToday: true,
    dateStr: todayStr,
  };
}

/**
 * Executes a deterministic tool call against MongoDB with authenticated user isolation
 */
export async function executeAiTool(
  toolName: string,
  args: any,
  userId: string
): Promise<any> {
  await connectToDatabase();
  const userObjectId = new mongoose.Types.ObjectId(userId);

  switch (toolName) {
    case "get_user_profile": {
      const user = await User.findById(userObjectId);
      if (!user) return { error: "User profile not found." };
      return {
        name: user.name,
        email: user.email,
        college: user.college || "Not set",
        branch: user.branch || "Not set",
        semester: user.semester || 1,
        rollNumber: user.rollNumber || "Not set",
        cgpa: user.cgpa ?? null,
        sgpaHistory: user.sgpaHistory || [],
        targetAttendancePercentage: user.targetAttendancePercentage || 75,
        notificationPreferences: {
          webPush: user.notificationPreferences?.webPush ?? true,
          telegram: user.notificationPreferences?.telegram ?? true,
          dailyCheckinTime: user.notificationPreferences?.dailyCheckinTime || "16:00",
          timezone: user.notificationPreferences?.timezone || "Asia/Kolkata",
        },
        telegramConnected: Boolean(user.telegramChatId),
        telegramChatId: user.telegramChatId || "",
        accountCreatedAt: user.createdAt?.toISOString().split("T")[0] || "",
      };
    }

    case "get_academic_dashboard_overview": {
      const user = await User.findById(userObjectId);
      const subjects = await Subject.find({ userId: userObjectId }).sort({ code: 1 });
      const totalCredits = subjects.reduce((sum, s) => sum + (s.credit || 0), 0);
      const defaultTarget = user?.targetAttendancePercentage || 75;

      const attendanceAgg = await Attendance.aggregate([
        { $match: { userId: userObjectId } },
        {
          $group: {
            _id: { subjectId: "$subjectId", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]);

      const countMap: Record<string, number> = {};
      for (const row of attendanceAgg) {
        if (row._id?.subjectId && row._id?.status) {
          countMap[`${row._id.subjectId.toString()}_${row._id.status}`] = row.count;
        }
      }

      let totalAttended = 0;
      let totalAbsent = 0;
      const subjectMetrics = subjects.map((sub) => {
        const subId = sub._id.toString();
        const attended = countMap[`${subId}_Attended`] || 0;
        const absent = countMap[`${subId}_Absent`] || 0;
        const conducted = attended + absent;
        const percentage = conducted === 0 ? 100 : Number(((attended / conducted) * 100).toFixed(1));
        totalAttended += attended;
        totalAbsent += absent;
        return {
          code: sub.code,
          name: sub.name,
          credit: sub.credit,
          faculty: sub.faculty || "Not assigned",
          attended,
          conducted,
          percentage,
          status: percentage >= (sub.minAttendanceThreshold || defaultTarget) ? "Safe" : "Warning",
        };
      });

      const totalConducted = totalAttended + totalAbsent;
      const overallPercentage = totalConducted === 0 ? 100 : Number(((totalAttended / totalConducted) * 100).toFixed(1));

      // Today's classes
      const istOffset = 5.5 * 60 * 60 * 1000;
      const istDate = new Date(Date.now() + istOffset);
      const dayOfWeek = istDate.getUTCDay();
      const slots = await Timetable.find({ userId: userObjectId, dayOfWeek, isActive: true })
        .populate("subjectId", "code name room")
        .sort({ "timeSlot.startTime": 1 });

      // Upcoming holiday/exam
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const nextEvent = await AcademicEvent.findOne({ userId: userObjectId, date: { $gte: today } }).sort({ date: 1 });

      return {
        profile: {
          name: user?.name,
          email: user?.email,
          college: user?.college || "Amrita Vishwa Vidhyapeetham",
          branch: user?.branch || "Computer Science",
          semester: user?.semester || 6,
          rollNumber: user?.rollNumber || "CH.SC.U4CSE4103",
          targetAttendancePercentage: defaultTarget,
          telegramConnected: Boolean(user?.telegramChatId),
        },
        enrolment: {
          totalSubjects: subjects.length,
          totalCredits,
          subjects: subjects.map((s) => `${s.code} - ${s.name} (${s.credit} credits)`),
        },
        attendance: {
          overallPercentage,
          totalConducted,
          totalAttended,
          totalAbsent,
          targetPercentage: defaultTarget,
          status: overallPercentage >= defaultTarget ? "Safe" : "Warning",
          subjectBreakdown: subjectMetrics,
        },
        todaySchedule: {
          totalClasses: slots.length,
          classes: slots.map((s: any) => ({
            code: s.subjectId?.code || "Unknown",
            name: s.subjectId?.name || "Unknown",
            time: `${s.timeSlot.startTime} - ${s.timeSlot.endTime}`,
            room: s.room || "TBA",
          })),
        },
        nextEvent: nextEvent
          ? {
              title: nextEvent.title,
              date: nextEvent.date.toISOString().split("T")[0],
              isHoliday: nextEvent.isHoliday,
              type: nextEvent.type,
            }
          : null,
      };
    }

    case "get_enrolled_subjects": {
      const subjects = await Subject.find({ userId: userObjectId }).sort({ code: 1 });
      const totalCredits = subjects.reduce((sum, s) => sum + (s.credit || 0), 0);

      if (args?.subjectCodeOrName) {
        const query = args.subjectCodeOrName.toLowerCase().trim();
        const matched = subjects.filter(
          (s) => s.code.toLowerCase().includes(query) || s.name.toLowerCase().includes(query)
        );
        return {
          totalSubjects: subjects.length,
          matchedCount: matched.length,
          subjects: matched.map((s) => ({
            code: s.code,
            name: s.name,
            credit: s.credit,
            faculty: s.faculty || "Not assigned",
            minAttendanceThreshold: s.minAttendanceThreshold || 75,
            color: s.color,
          })),
        };
      }

      return {
        totalSubjects: subjects.length,
        totalCredits,
        subjects: subjects.map((s) => ({
          code: s.code,
          name: s.name,
          credit: s.credit,
          faculty: s.faculty || "Not assigned",
          minAttendanceThreshold: s.minAttendanceThreshold || 75,
          color: s.color,
        })),
      };
    }

    case "get_schedule_for_day":
    case "get_today_schedule": {
      const resolved = resolveTargetDateAndDay(args?.dayOrDate);
      const istOffset = 5.5 * 60 * 60 * 1000;
      const istDate = new Date(Date.now() + istOffset);
      const hours = String(istDate.getUTCHours()).padStart(2, "0");
      const minutes = String(istDate.getUTCMinutes()).padStart(2, "0");
      const currentTimeIST = `${hours}:${minutes}`;

      // Check for holiday
      const startOfDay = new Date(resolved.targetDate);
      startOfDay.setUTCHours(0, 0, 0, 0);
      const endOfDay = new Date(resolved.targetDate);
      endOfDay.setUTCHours(23, 59, 59, 999);

      const holiday = await AcademicEvent.findOne({
        userId: userObjectId,
        isHoliday: true,
        date: { $gte: startOfDay, $lte: endOfDay },
      });

      if (holiday) {
        return {
          day: resolved.dayName,
          date: resolved.dateStr,
          isToday: resolved.isToday,
          isHoliday: true,
          holidayTitle: holiday.title,
          currentTimeIST: resolved.isToday ? currentTimeIST : undefined,
          message: `${resolved.isToday ? "Today" : resolved.dayName} is an academic holiday: "${holiday.title}". No regular classes scheduled.`,
        };
      }

      const slots = await Timetable.find({
        userId: userObjectId,
        dayOfWeek: resolved.dayOfWeek,
        isActive: true,
      })
        .populate("subjectId", "code name color room faculty")
        .sort({ "timeSlot.startTime": 1 });

      const currentSlot = resolved.isToday
        ? slots.find((s: any) => s.timeSlot.startTime <= currentTimeIST && s.timeSlot.endTime >= currentTimeIST)
        : null;
      const nextSlot = resolved.isToday
        ? slots.find((s: any) => s.timeSlot.startTime > currentTimeIST)
        : null;

      return {
        day: resolved.dayName,
        date: resolved.dateStr,
        isToday: resolved.isToday,
        currentTimeIST: resolved.isToday ? currentTimeIST : undefined,
        currentClass: currentSlot
          ? {
              code: (currentSlot as any).subjectId?.code || "Unknown",
              name: (currentSlot as any).subjectId?.name || "Unknown",
              time: `${currentSlot.timeSlot.startTime} - ${currentSlot.timeSlot.endTime}`,
              room: currentSlot.room || "TBA",
              type: currentSlot.type,
            }
          : null,
        nextClass: nextSlot
          ? {
              code: (nextSlot as any).subjectId?.code || "Unknown",
              name: (nextSlot as any).subjectId?.name || "Unknown",
              time: `${nextSlot.timeSlot.startTime} - ${nextSlot.timeSlot.endTime}`,
              room: nextSlot.room || "TBA",
              type: nextSlot.type,
            }
          : null,
        totalClasses: slots.length,
        classes: slots.map((s: any) => ({
          subjectCode: s.subjectId?.code || "Unknown",
          subjectName: s.subjectId?.name || "Unknown",
          time: `${s.timeSlot.startTime} - ${s.timeSlot.endTime}`,
          room: s.room || "TBA",
          type: s.type,
          faculty: s.subjectId?.faculty || "",
        })),
      };
    }

    case "get_attendance_history_or_records": {
      const query: any = { userId: userObjectId };

      if (args?.status && args.status !== "All") {
        query.status = args.status;
      }

      if (args?.subjectNameOrCode) {
        const subQuery = args.subjectNameOrCode.toLowerCase().trim();
        const matchingSubjects = await Subject.find({
          userId: userObjectId,
          $or: [
            { code: { $regex: subQuery, $options: "i" } },
            { name: { $regex: subQuery, $options: "i" } },
          ],
        }).select("_id");
        query.subjectId = { $in: matchingSubjects.map((s) => s._id) };
      }

      if (args?.date) {
        const istOffset = 5.5 * 60 * 60 * 1000;
        const nowUtc = new Date();
        const todayIst = new Date(nowUtc.getTime() + istOffset);
        let targetDate = todayIst;

        const dStr = args.date.trim().toLowerCase();
        if (dStr === "yesterday") {
          targetDate = new Date(todayIst.getTime() - 24 * 60 * 60 * 1000);
        } else if (dStr !== "today") {
          const p = new Date(args.date);
          if (!isNaN(p.getTime())) targetDate = p;
        }

        const startOfDay = new Date(targetDate);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(targetDate);
        endOfDay.setHours(23, 59, 59, 999);
        query.date = { $gte: startOfDay, $lte: endOfDay };
      }

      const limit = Number(args?.limit) || 20;
      const records = await Attendance.find(query)
        .populate("subjectId", "code name")
        .sort({ date: -1, markedAt: -1 })
        .limit(limit);

      return {
        count: records.length,
        records: records.map((r: any) => ({
          date: r.date?.toISOString().split("T")[0],
          subjectCode: r.subjectId?.code || "Unknown",
          subjectName: r.subjectId?.name || "Unknown",
          status: r.status,
          source: r.source,
          markedAt: r.markedAt?.toISOString(),
          notes: r.notes || "",
        })),
      };
    }

    case "mark_attendance_checkin": {
      const action = args?.action || "get_checkin_status";
      const { getOrCreateDailyCheckin } = await import("@/lib/attendance/session-generator");
      const { createAuditLog } = await import("@/lib/db/audit");
      const checkin = await getOrCreateDailyCheckin(userObjectId, new Date());

      if (action === "get_checkin_status") {
        return {
          isHoliday: checkin.isHoliday,
          holidayTitle: checkin.holidayTitle,
          allConfirmed: checkin.allConfirmed,
          totalClasses: checkin.items.length,
          classes: checkin.items.map((i) => ({
            code: i.subjectCode,
            name: i.subjectName,
            time: `${i.startTime} - ${i.endTime}`,
            status: i.status,
          })),
        };
      }

      if (action === "mark_all_attended") {
        let count = 0;
        for (const item of checkin.items) {
          await Attendance.updateOne(
            { _id: item.attendanceId, userId: userObjectId },
            { $set: { status: "Attended", markedAt: new Date(), source: "ai_assistant" } }
          );
          count++;
        }
        await createAuditLog({
          userId: userObjectId,
          action: "AI_ASSISTANT_MARK_ALL_ATTENDED",
          entityType: "Attendance",
          entityId: userObjectId,
          newData: { status: "Attended", count },
          reason: "Marked all classes attended via AI Assistant",
        });
        return {
          success: true,
          message: `Successfully marked all ${count} classes for today as Attended!`,
          updatedCount: count,
        };
      }

      return { error: `Action '${action}' not supported.` };
    }

    case "mark_subject_attendance": {
      const subjectQuery = String(args?.subjectQuery || "").trim().toLowerCase();
      const status = (args?.status || "Attended") as "Attended" | "Absent" | "Cancelled";
      const { targetDate, dateStr, dayName } = resolveTargetDateAndDay(args?.dateOrDay);

      if (!subjectQuery) {
        return { success: false, error: "Please specify which subject to mark." };
      }

      const { getOrCreateDailyCheckin } = await import("@/lib/attendance/session-generator");
      const { createAuditLog } = await import("@/lib/db/audit");
      const checkin = await getOrCreateDailyCheckin(userObjectId, targetDate);

      const matchedItems = checkin.items.filter(
        (i) =>
          i.subjectName.toLowerCase().includes(subjectQuery) ||
          i.subjectCode.toLowerCase().includes(subjectQuery)
      );

      let targetSubjectId: mongoose.Types.ObjectId | null = null;
      let targetSubjectCode = "";
      let targetSubjectName = "";
      let updatedCount = 0;

      if (matchedItems.length > 0) {
        for (const item of matchedItems) {
          await Attendance.updateOne(
            { _id: item.attendanceId, userId: userObjectId },
            { $set: { status, markedAt: new Date(), source: "ai_assistant" } }
          );
          updatedCount++;
          targetSubjectId = new mongoose.Types.ObjectId(item.subjectId);
          targetSubjectCode = item.subjectCode;
          targetSubjectName = item.subjectName;
        }
      } else {
        const subjects = await Subject.find({ userId: userObjectId });
        const matchedSubject = subjects.find(
          (s) =>
            s.name.toLowerCase().includes(subjectQuery) ||
            s.code.toLowerCase().includes(subjectQuery)
        );

        if (!matchedSubject) {
          return {
            success: false,
            error: `Could not find a subject matching "${args?.subjectQuery}".`,
          };
        }

        targetSubjectId = matchedSubject._id;
        targetSubjectCode = matchedSubject.code;
        targetSubjectName = matchedSubject.name;

        const dayStart = new Date(targetDate);
        dayStart.setHours(0, 0, 0, 0);
        const dayEnd = new Date(targetDate);
        dayEnd.setHours(23, 59, 59, 999);

        const existing = await Attendance.findOne({
          userId: userObjectId,
          subjectId: matchedSubject._id,
          date: { $gte: dayStart, $lte: dayEnd },
        });

        if (existing) {
          existing.status = status;
          existing.markedAt = new Date();
          existing.source = "ai_assistant";
          await existing.save();
        } else {
          await Attendance.create({
            userId: userObjectId,
            subjectId: matchedSubject._id,
            date: targetDate,
            status,
            markedAt: new Date(),
            source: "ai_assistant",
          });
        }
        updatedCount = 1;
      }

      await createAuditLog({
        userId: userObjectId,
        action: "AI_ASSISTANT_MARK_SUBJECT",
        entityType: "Attendance",
        entityId: targetSubjectId || userObjectId,
        newData: { subjectCode: targetSubjectCode, date: dateStr, status, updatedCount },
        reason: `Marked ${targetSubjectCode} as ${status} on ${dateStr} via J.A.R.V.I.S.`,
      });

      const allRecords = targetSubjectId
        ? await Attendance.find({ userId: userObjectId, subjectId: targetSubjectId })
        : [];
      const attended = allRecords.filter((r) => r.status === "Attended").length;
      const absent = allRecords.filter((r) => r.status === "Absent").length;
      const conducted = attended + absent;
      const updatedPercentage = conducted > 0 ? Number(((attended / conducted) * 100).toFixed(1)) : 100;

      return {
        success: true,
        subjectCode: targetSubjectCode,
        subjectName: targetSubjectName,
        date: dateStr,
        dayName,
        status,
        updatedCount,
        attended,
        conducted,
        updatedPercentage,
      };
    }

    case "get_subject_attendance": {
      const user = await User.findById(userObjectId).select("targetAttendancePercentage");
      const defaultTarget = user?.targetAttendancePercentage || 75;

      const subjects = await Subject.find({ userId: userObjectId });
      const attendanceAgg = await Attendance.aggregate([
        { $match: { userId: userObjectId } },
        {
          $group: {
            _id: { subjectId: "$subjectId", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]);

      const countMap: Record<string, number> = {};
      for (const row of attendanceAgg) {
        if (row._id?.subjectId && row._id?.status) {
          countMap[`${row._id.subjectId.toString()}_${row._id.status}`] = row.count;
        }
      }

      const metricsList = subjects.map((sub) => {
        const subId = sub._id.toString();
        const attended = countMap[`${subId}_Attended`] || 0;
        const absent = countMap[`${subId}_Absent`] || 0;
        const cancelled = countMap[`${subId}_Cancelled`] || 0;
        const pending = countMap[`${subId}_Pending`] || 0;

        return calculateSubjectMetrics({
          subjectId: subId,
          subjectCode: sub.code,
          subjectName: sub.name,
          attended,
          absent,
          cancelled,
          pending,
          targetPercentage: Math.max(defaultTarget, sub.minAttendanceThreshold || defaultTarget),
        });
      });

      if (args?.subjectNameOrCode) {
        const query = args.subjectNameOrCode.toLowerCase().trim();
        const matched = metricsList.find(
          (m) =>
            m.subjectCode.toLowerCase().includes(query) ||
            m.subjectName.toLowerCase().includes(query)
        );

        if (!matched) {
          return {
            error: `No subject matching '${args.subjectNameOrCode}' was found in your registered subjects.`,
            availableSubjects: metricsList.map((m) => `${m.subjectCode} - ${m.subjectName}`),
          };
        }

        return matched;
      }

      const overall = calculateOverallMetrics(metricsList, defaultTarget);
      return { overall, subjects: metricsList };
    }

    case "calculate_bunk_and_targets": {
      const user = await User.findById(userObjectId).select("targetAttendancePercentage");
      const target = args.targetPercentage ? Number(args.targetPercentage) : user?.targetAttendancePercentage || 75;

      // Fetch attendance metrics
      const subjects = await Subject.find({ userId: userObjectId });
      const attendanceAgg = await Attendance.aggregate([
        { $match: { userId: userObjectId } },
        {
          $group: {
            _id: { subjectId: "$subjectId", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]);

      const countMap: Record<string, number> = {};
      for (const row of attendanceAgg) {
        if (row._id?.subjectId && row._id?.status) {
          countMap[`${row._id.subjectId.toString()}_${row._id.status}`] = row.count;
        }
      }

      if (args.subjectNameOrCode) {
        const query = args.subjectNameOrCode.toLowerCase().trim();
        const sub = subjects.find(
          (s) => s.code.toLowerCase().includes(query) || s.name.toLowerCase().includes(query)
        );

        if (!sub) {
          return { error: `Subject '${args.subjectNameOrCode}' not found.` };
        }

        const subId = sub._id.toString();
        const attended = countMap[`${subId}_Attended`] || 0;
        const absent = countMap[`${subId}_Absent`] || 0;
        const conducted = attended + absent;
        const currentPercentage = conducted === 0 ? 100 : Number(((attended / conducted) * 100).toFixed(2));
        const needed = calculateClassesNeeded(attended, conducted, target);
        const canMiss = calculateMaxClassesCanMiss(attended, conducted, target);

        return {
          subjectCode: sub.code,
          subjectName: sub.name,
          targetPercentage: target,
          currentPercentage,
          conducted,
          attended,
          absent,
          classesNeededToReachTarget: needed,
          maxClassesCanMiss: canMiss,
          verdict:
            currentPercentage >= target
              ? `You can safely miss ${canMiss} class(es) while keeping your attendance above ${target}%.`
              : `You must attend the next ${needed} consecutive class(es) to reach ${target}%.`,
        };
      }

      // Overall
      let totalAttended = 0;
      let totalAbsent = 0;
      for (const sub of subjects) {
        const subId = sub._id.toString();
        totalAttended += countMap[`${subId}_Attended`] || 0;
        totalAbsent += countMap[`${subId}_Absent`] || 0;
      }
      const totalConducted = totalAttended + totalAbsent;
      const overallPercentage = totalConducted === 0 ? 100 : Number(((totalAttended / totalConducted) * 100).toFixed(2));
      const needed = calculateClassesNeeded(totalAttended, totalConducted, target);
      const canMiss = calculateMaxClassesCanMiss(totalAttended, totalConducted, target);

      return {
        scope: "Overall",
        targetPercentage: target,
        currentPercentage: overallPercentage,
        totalConducted,
        totalAttended,
        totalAbsent,
        classesNeededToReachTarget: needed,
        maxClassesCanMiss: canMiss,
        verdict:
          overallPercentage >= target
            ? `Overall, you have a buffer to miss ${canMiss} classes while staying at or above ${target}%.`
            : `Overall, you must attend ${needed} consecutive classes to raise your cumulative attendance to ${target}%.`,
      };
    }

    case "get_lowest_attendance_subject": {
      const subjects = await Subject.find({ userId: userObjectId });
      if (subjects.length === 0) {
        return { message: "No subjects registered yet." };
      }

      const attendanceAgg = await Attendance.aggregate([
        { $match: { userId: userObjectId } },
        {
          $group: {
            _id: { subjectId: "$subjectId", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]);

      const countMap: Record<string, number> = {};
      for (const row of attendanceAgg) {
        if (row._id?.subjectId && row._id?.status) {
          countMap[`${row._id.subjectId.toString()}_${row._id.status}`] = row.count;
        }
      }

      const list = subjects.map((sub) => {
        const subId = sub._id.toString();
        const attended = countMap[`${subId}_Attended`] || 0;
        const absent = countMap[`${subId}_Absent`] || 0;
        const conducted = attended + absent;
        const pct = conducted === 0 ? 100 : (attended / conducted) * 100;
        return {
          code: sub.code,
          name: sub.name,
          attended,
          conducted,
          percentage: Number(pct.toFixed(2)),
        };
      });

      // Filter to subjects that had at least 1 conducted class
      const conductedList = list.filter((l) => l.conducted > 0);
      if (conductedList.length === 0) {
        return { message: "No conducted classes recorded yet across subjects." };
      }

      conductedList.sort((a, b) => a.percentage - b.percentage);
      const lowest = conductedList[0];

      return {
        lowestAttendanceSubject: lowest,
        warning: lowest.percentage < 75 ? "CRITICAL: Attendance below 75% threshold!" : "Attendance is within safe range.",
      };
    }

    case "get_upcoming_academic_events": {
      const query: any = { userId: userObjectId };

      if (args.searchTerm && typeof args.searchTerm === "string" && args.searchTerm.trim()) {
        const term = args.searchTerm.trim();
        const regex = new RegExp(term, "i");
        query.$or = [{ title: regex }, { description: regex }];
      } else {
        const daysAhead = args.daysAhead || 180;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const futureDate = new Date(today);
        futureDate.setDate(futureDate.getDate() + daysAhead);
        query.date = { $gte: today, $lte: futureDate };
      }

      if (args.eventType && args.eventType !== "All") {
        query.type = args.eventType;
      }

      const events = await AcademicEvent.find(query)
        .populate("subjectId", "code name")
        .sort({ date: 1 });

      let formattedEvents = events.map((e: any) => ({
        title: e.title,
        type: e.type,
        date: e.date.toISOString().split("T")[0],
        endDate: e.endDate ? e.endDate.toISOString().split("T")[0] : undefined,
        subject: e.subjectId?.code || undefined,
        isHoliday: e.isHoliday,
        description: e.description,
      }));

      // Fallback: If no events found in AcademicEvent collection, search latest uploaded calendar document
      if (formattedEvents.length === 0) {
        const { UploadedDocument } = await import("@/lib/db/models/UploadedDocument");
        const doc = await UploadedDocument.findOne({
          userId: userObjectId,
          fileType: "academic_calendar_pdf",
        }).sort({ createdAt: -1 });

        const extractedCalendar = doc?.extractedData?.calendarEvents || [];
        if (extractedCalendar.length > 0) {
          const matchingEvents = args.searchTerm && typeof args.searchTerm === "string" && args.searchTerm.trim()
            ? extractedCalendar.filter((ev: any) => {
                const term = args.searchTerm.toLowerCase().trim();
                return ev.title?.toLowerCase().includes(term) || ev.description?.toLowerCase().includes(term);
              })
            : extractedCalendar.slice(0, 30);

          formattedEvents = matchingEvents.map((ev: any) => ({
            title: ev.title,
            type: ev.type || "Event",
            date: ev.date,
            endDate: ev.endDate,
            subject: undefined,
            isHoliday: Boolean(ev.isHoliday),
            description: ev.description || ev.title,
          }));
        }
      }

      return {
        count: formattedEvents.length,
        events: formattedEvents,
      };
    }

    case "get_weekly_timetable": {
      const slots = await Timetable.find({
        userId: userObjectId,
        isActive: true,
      })
        .populate("subjectId", "code name room color faculty")
        .sort({ dayOfWeek: 1, "timeSlot.startTime": 1 });

      const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      const scheduleByDay: Record<string, any[]> = {};

      for (let i = 1; i <= 6; i++) {
        scheduleByDay[dayNames[i]] = [];
      }

      for (const slot of slots as any[]) {
        const dName = dayNames[slot.dayOfWeek];
        if (!scheduleByDay[dName]) scheduleByDay[dName] = [];
        scheduleByDay[dName].push({
          subjectCode: slot.subjectId?.code || "Unknown",
          subjectName: slot.subjectId?.name || "Unknown",
          time: `${slot.timeSlot.startTime} - ${slot.timeSlot.endTime}`,
          room: slot.room || "TBA",
          type: slot.type,
        });
      }

      return { schedule: scheduleByDay };
    }

    case "predict_semester_attendance": {
      const userDoc = await User.findById(userObjectId).select("targetAttendancePercentage");
      const defaultTarget = userDoc?.targetAttendancePercentage || 75;

      const subjects = await Subject.find({ userId: userObjectId }).sort({ code: 1 });
      const attendanceAgg = await Attendance.aggregate([
        { $match: { userId: userObjectId } },
        {
          $group: {
            _id: { subjectId: "$subjectId", status: "$status" },
            count: { $sum: 1 },
          },
        },
      ]);

      const countMap: Record<string, number> = {};
      for (const row of attendanceAgg) {
        if (row._id?.subjectId && row._id?.status) {
          countMap[`${row._id.subjectId.toString()}_${row._id.status}`] = row.count;
        }
      }

      const subjectMetrics = subjects.map((sub) => {
        const subId = sub._id.toString();
        const attended = countMap[`${subId}_Attended`] || 0;
        const absent = countMap[`${subId}_Absent`] || 0;
        const cancelled = countMap[`${subId}_Cancelled`] || 0;
        const pending = countMap[`${subId}_Pending`] || 0;
        return calculateSubjectMetrics({
          subjectId: subId,
          subjectCode: sub.code,
          subjectName: sub.name,
          color: sub.color,
          attended,
          absent,
          cancelled,
          pending,
          targetPercentage: Math.max(defaultTarget, sub.minAttendanceThreshold || defaultTarget),
        });
      });

      const [timetableSlots, academicEvents] = await Promise.all([
        Timetable.find({ userId: userObjectId, isActive: true }).select("subjectId dayOfWeek"),
        AcademicEvent.find({ userId: userObjectId }).select("date endDate type isHoliday"),
      ]);

      const predictions = calculateSemesterPredictions({
        subjects: subjectMetrics,
        timetableSlots: timetableSlots.map((s) => ({
          subjectId: s.subjectId.toString(),
          dayOfWeek: s.dayOfWeek,
        })),
        academicEvents: academicEvents.map((ev) => ({
          date: ev.date,
          endDate: ev.endDate,
          type: ev.type,
          isHoliday: ev.isHoliday,
        })),
        targetPercentage: defaultTarget,
      });

      if (args?.subjectNameOrCode) {
        const cleanQuery = args.subjectNameOrCode.toLowerCase().trim();
        const matched = predictions.subjects.find(
          (s) =>
            s.subjectCode.toLowerCase() === cleanQuery ||
            s.subjectName.toLowerCase().includes(cleanQuery)
        );
        if (matched) {
          return {
            searchedSubject: args.subjectNameOrCode,
            semesterEndDate: predictions.semesterEndDate,
            daysRemaining: predictions.daysRemaining,
            prediction: matched,
            summaryMessage: matched.canReachTarget
              ? `In ${matched.subjectCode}, you currently have ${matched.currentPercentage}% (${matched.currentAttended}/${matched.currentConducted}). With ${matched.remainingClasses} class(es) remaining until semester end (${predictions.semesterEndDate}), your maximum achievable attendance is ${matched.maxAchievablePercentage}%. You must attend at least ${matched.classesNeededOfRemaining} of the remaining classes to achieve your ${matched.targetPercentage}% target (you can safely miss up to ${matched.maxCanMissOfRemaining}).`
              : `⚠️ Warning: In ${matched.subjectCode}, even if you attend 100% of the remaining ${matched.remainingClasses} classes, your maximum attendance will only reach ${matched.maxAchievablePercentage}%, which is below your target of ${matched.targetPercentage}%.`,
          };
        }
      }

      return predictions;
    }

    case "simulate_leave_impact": {
      const rawInput = String(args?.dateOrDay || "").trim();
      const istOffset = 5.5 * 60 * 60 * 1000;
      const nowIst = new Date(Date.now() + istOffset);
      let targetDate = new Date(nowIst);

      const lowerInput = rawInput.toLowerCase();
      const dayNames = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
      const matchedDayIdx = dayNames.findIndex((d) => lowerInput === d || lowerInput === d.slice(0, 3));

      if (lowerInput === "tomorrow") {
        targetDate.setUTCDate(targetDate.getUTCDate() + 1);
      } else if (lowerInput === "today" || !rawInput) {
        // keep today
      } else if (matchedDayIdx !== -1) {
        const diff = (matchedDayIdx - targetDate.getUTCDay() + 7) % 7 || 7;
        targetDate.setUTCDate(targetDate.getUTCDate() + diff);
      } else {
        const cleaned = rawInput
          .replace(/(\d+)(st|nd|rd|th)\b/gi, "$1")
          .replace(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi, "")
          .replace(/which is/gi, "")
          .trim();
        const parsed = new Date(cleaned);
        if (!isNaN(parsed.getTime())) {
          targetDate = parsed;
        }
      }

      const dayOfWeek = targetDate.getUTCDay();
      const dayLabel = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dayOfWeek];
      const dateStr = targetDate.toISOString().split("T")[0];

      const startOfDay = new Date(dateStr + "T00:00:00.000Z");
      const endOfDay = new Date(dateStr + "T23:59:59.999Z");
      const holiday = await AcademicEvent.findOne({
        userId: userObjectId,
        isHoliday: true,
        date: { $lte: endOfDay },
        $or: [{ endDate: { $gte: startOfDay } }, { endDate: { $exists: false } }, { endDate: null }],
      });

      if (holiday) {
        return {
          date: dateStr,
          dayOfWeek: dayLabel,
          isHoliday: true,
          holidayTitle: holiday.title,
          message: `${dateStr} (${dayLabel}) is marked as a holiday (${holiday.title}). No classes will be conducted, so your attendance will not drop.`,
          affectedSubjects: [],
        };
      }

      const [slots, userDoc, subjects, attendanceAgg] = await Promise.all([
        Timetable.find({ userId: userObjectId, dayOfWeek, isActive: true })
          .populate("subjectId", "name code color minAttendanceThreshold")
          .sort({ "timeSlot.startTime": 1 }),
        User.findById(userObjectId).select("targetAttendancePercentage"),
        Subject.find({ userId: userObjectId }).sort({ code: 1 }),
        Attendance.aggregate([
          { $match: { userId: userObjectId } },
          {
            $group: {
              _id: { subjectId: "$subjectId", status: "$status" },
              count: { $sum: 1 },
            },
          },
        ]),
      ]);

      const defaultTarget = userDoc?.targetAttendancePercentage || 75;
      const countMap: Record<string, number> = {};
      for (const row of attendanceAgg) {
        if (row._id?.subjectId && row._id?.status) {
          countMap[`${row._id.subjectId.toString()}_${row._id.status}`] = row.count;
        }
      }

      const periodsBySubject: Record<string, { subject: any; periods: number; times: string[] }> = {};
      for (const s of slots) {
        const sub: any = s.subjectId;
        if (!sub || !sub._id) continue;
        const sid = sub._id.toString();
        if (!periodsBySubject[sid]) {
          periodsBySubject[sid] = { subject: sub, periods: 0, times: [] };
        }
        periodsBySubject[sid].periods += 1;
        periodsBySubject[sid].times.push(`${s.timeSlot?.startTime || ""}-${s.timeSlot?.endTime || ""}`);
      }

      let totalAttended = 0;
      let totalConducted = 0;
      for (const sub of subjects) {
        const sid = sub._id.toString();
        const att = countMap[`${sid}_Attended`] || 0;
        const abs = countMap[`${sid}_Absent`] || 0;
        totalAttended += att;
        totalConducted += att + abs;
      }

      const affectedSubjects = Object.values(periodsBySubject).map(({ subject, periods, times }) => {
        const sid = subject._id.toString();
        const att = countMap[`${sid}_Attended`] || 0;
        const abs = countMap[`${sid}_Absent`] || 0;
        const cond = att + abs;
        const targetPct = Math.max(defaultTarget, subject.minAttendanceThreshold || defaultTarget);
        const currentPct = cond > 0 ? Number(((att / cond) * 100).toFixed(2)) : 100;
        const projectedCond = cond + periods;
        const projectedPct = projectedCond > 0 ? Number(((att / projectedCond) * 100).toFixed(2)) : 0;
        const drop = Number((currentPct - projectedPct).toFixed(2));
        const statusAfterLeave =
          projectedPct >= targetPct ? "Safe" : projectedPct >= targetPct - 5 ? "Warning" : "Critical";

        return {
          code: subject.code,
          name: subject.name,
          periodsOnDay: periods,
          timeSlots: times,
          currentAttended: att,
          currentConducted: cond,
          currentPercentage: currentPct,
          projectedAttended: att,
          projectedConducted: projectedCond,
          projectedPercentage: projectedPct,
          percentageDrop: drop,
          targetPercentage: targetPct,
          statusAfterLeave,
        };
      });

      const totalPeriodsMissed = affectedSubjects.reduce((sum, s) => sum + s.periodsOnDay, 0);
      const overallCurrentPct = totalConducted > 0 ? Number(((totalAttended / totalConducted) * 100).toFixed(2)) : 100;
      const overallProjectedCond = totalConducted + totalPeriodsMissed;
      const overallProjectedPct =
        overallProjectedCond > 0 ? Number(((totalAttended / overallProjectedCond) * 100).toFixed(2)) : 0;

      return {
        date: dateStr,
        dayOfWeek: dayLabel,
        isHoliday: false,
        totalPeriodsMissed,
        targetPercentage: defaultTarget,
        overallCurrent: {
          attended: totalAttended,
          conducted: totalConducted,
          percentage: overallCurrentPct,
        },
        overallAfterLeave: {
          attended: totalAttended,
          conducted: overallProjectedCond,
          percentage: overallProjectedPct,
          drop: Number((overallCurrentPct - overallProjectedPct).toFixed(2)),
        },
        affectedSubjects,
      };
    }

    case "get_uploaded_document_details": {
      const { UploadedDocument } = await import("@/lib/db/models/UploadedDocument");
      const query: any = { userId: userObjectId };
      if (args?.documentType && args.documentType !== "all") {
        query.fileType = args.documentType;
      }
      const docs = await UploadedDocument.find(query).sort({ createdAt: -1 }).limit(5);

      if (docs.length === 0) {
        return {
          message: "No documents have been uploaded yet. The student can upload timetable or calendar PDFs on the Upload page.",
          documents: [],
        };
      }

      return {
        count: docs.length,
        documents: docs.map((d: any) => ({
          documentId: d._id,
          fileName: d.fileName,
          fileType: d.fileType,
          uploadedAt: d.createdAt,
          isVerified: d.isVerifiedByUser,
          detectedSubjects: d.extractedData?.subjects || [],
          timetableSlotsCount: d.extractedData?.timetableSlots?.length || 0,
          calendarEventsCount: d.extractedData?.calendarEvents?.length || 0,
          calendarEvents: (d.extractedData?.calendarEvents || []).slice(0, 30),
          rawTextSample: d.rawText ? d.rawText.slice(0, 3000) : "No text available.",
        })),
      };
    }

    case "get_gate_study_schedule_today": {
      const { GateSubject } = await import("@/lib/db/models/GateSubject");
      const { GateUserSettings } = await import("@/lib/db/models/GateUserSettings");
      const { GateProgress } = await import("@/lib/db/models/GateProgress");
      const { generateGateSchedule } = await import("@/lib/gate/scheduler");

      const [subjects, settings] = await Promise.all([
        GateSubject.find({ userId: userObjectId }).sort({ priorityOrder: 1 }),
        GateUserSettings.findOne({ userId: userObjectId }),
      ]);

      const schedule = generateGateSchedule({
        subjects,
        startDate: new Date(),
        daysToGenerate: 1,
        dailyStudyHours: settings?.dailyStudyHours || 10,
      });

      const todayPlan = schedule[0];

      const istOffset = 5.5 * 60 * 60 * 1000;
      const todayIst = new Date(Date.now() + istOffset);
      const startOfDay = new Date(todayIst);
      startOfDay.setUTCHours(0, 0, 0, 0);
      const endOfDay = new Date(todayIst);
      endOfDay.setUTCHours(23, 59, 59, 999);

      const todayProgress = await GateProgress.find({
        userId: userObjectId,
        date: { $gte: startOfDay, $lte: endOfDay },
      }).populate("subjectId", "name code");

      const hoursStudiedToday = todayProgress.reduce((sum, p) => sum + (p.hoursStudied || 0), 0);
      const videosCompletedToday = todayProgress.reduce((sum, p) => sum + (p.videosCompleted || 0), 0);

      return {
        date: todayPlan.date,
        dayName: todayPlan.dayName,
        isRestDay: todayPlan.isRestDay,
        totalPlannedHours: todayPlan.totalPlannedHours,
        hoursStudiedToday,
        videosCompletedToday,
        statusSummary: todayPlan.statusSummary,
        slots: todayPlan.slots.map((s) => ({
          timeSlot: s.timeSlot,
          subject: s.subjectName,
          code: s.subjectCode,
          type: s.sessionType,
          plannedHours: s.plannedHours,
          plannedVideos: s.plannedVideos,
          topics: s.topics,
        })),
      };
    }

    case "get_gate_workload_and_deadline_status": {
      const { GateSubject } = await import("@/lib/db/models/GateSubject");
      const { GateUserSettings } = await import("@/lib/db/models/GateUserSettings");
      const { calculateGateWorkload } = await import("@/lib/gate/calculations");

      const [subjects, settings] = await Promise.all([
        GateSubject.find({ userId: userObjectId }).sort({ priorityOrder: 1 }),
        GateUserSettings.findOne({ userId: userObjectId }),
      ]);

      const workload = calculateGateWorkload({
        subjects,
        deadline: settings?.phase1Deadline,
        gateExamDate: settings?.gateExamDate || new Date("2027-02-06T09:00:00.000Z"),
        dailyStudyHours: settings?.dailyStudyHours || 6,
        playbackSpeed: settings?.playbackSpeed || 1.0,
      });

      return {
        examLabel: settings?.examLabel || "Exam",
        studyStyle: settings?.studyStyle || "topics",
        dailyStudyHours: settings?.dailyStudyHours || 6,
        phase1Deadline: settings?.phase1Deadline ? new Date(settings.phase1Deadline).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Dec 31, 2026",
        totalRemainingVideos: workload.totalRemainingVideos,
        totalRemainingHours: workload.totalRemainingHours,
        totalCompletedVideos: workload.totalCompletedVideos,
        overallCompletionPercentage: workload.overallCompletionPercentage,
        daysRemainingUntilGateExam: workload.daysRemainingUntilGateExam,
        daysRemainingUntilDeadline: workload.daysRemainingUntilDeadline,
        gateExamDate: workload.gateExamDate,
        dailyMotivation: workload.motivation,
        effectiveStudyDays: workload.effectiveStudyDays,
        totalAvailableStudyHours: workload.totalAvailableStudyHours,
        dailyRequiredLectureHours: workload.dailyRequiredLectureHours,
        workloadGapHours: workload.workloadGapHours,
        isFeasibleByDeadline: workload.isFeasibleByDeadline,
        feasibilityVerdict: workload.feasibilityVerdict,
        highPriorityRemainingHours: workload.highPriorityRemainingHours,
        lowPriorityRemainingHours: workload.lowPriorityRemainingHours,
        recommendations: workload.recommendations,
      };
    }

    case "get_gate_subject_breakdown": {
      const { GateSubject } = await import("@/lib/db/models/GateSubject");

      const subjects = await GateSubject.find({ userId: userObjectId }).sort({ priorityOrder: 1 });

      if (args?.subjectNameOrCode) {
        const query = args.subjectNameOrCode.toLowerCase().trim();
        const matched = subjects.find(
          (s) => s.code.toLowerCase().includes(query) || s.name.toLowerCase().includes(query)
        );
        if (!matched) {
          return { error: `GATE subject '${args.subjectNameOrCode}' not found.` };
        }
        const remH = Number((matched.remainingVideos * (matched.averageVideoDuration || 1.5)).toFixed(1));
        const init = matched.initialVideos || matched.remainingVideos;
        const pct = init > 0 ? Number((((matched.completedVideos || 0) / init) * 100).toFixed(1)) : 100;
        return {
          name: matched.name,
          code: matched.code,
          priority: matched.priority,
          priorityOrder: matched.priorityOrder,
          remainingVideos: matched.remainingVideos,
          completedVideos: matched.completedVideos || 0,
          averageVideoDuration: matched.averageVideoDuration,
          remainingHours: remH,
          completionPercentage: pct,
          status: matched.status,
        };
      }

      return {
        totalSubjects: subjects.length,
        subjects: subjects.map((s) => ({
          name: s.name,
          code: s.code,
          priority: s.priority,
          priorityOrder: s.priorityOrder,
          remainingVideos: s.remainingVideos,
          completedVideos: s.completedVideos || 0,
          averageVideoDuration: s.averageVideoDuration,
          remainingHours: Number((s.remainingVideos * (s.averageVideoDuration || 1.5)).toFixed(1)),
          completionPercentage: s.initialVideos > 0 ? Number((((s.completedVideos || 0) / s.initialVideos) * 100).toFixed(1)) : 100,
          status: s.status,
        })),
      };
    }

    case "get_gate_weekly_study_report": {
      const { GateSubject } = await import("@/lib/db/models/GateSubject");
      const { GateProgress } = await import("@/lib/db/models/GateProgress");
      const { GateUserSettings } = await import("@/lib/db/models/GateUserSettings");

      const [subjects, settings] = await Promise.all([
        GateSubject.find({ userId: userObjectId }).sort({ priorityOrder: 1 }),
        GateUserSettings.findOne({ userId: userObjectId }),
      ]);

      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      const logs = await GateProgress.find({
        userId: userObjectId,
        date: { $gte: sevenDaysAgo },
      }).populate("subjectId", "name code priority");

      const totalActualHours = Number(logs.reduce((sum, l) => sum + (l.hoursStudied || 0), 0).toFixed(1));
      const totalVideosCompleted = logs.reduce((sum, l) => sum + (l.videosCompleted || 0), 0);
      const targetDailyHours = settings?.dailyStudyHours || 10;
      const targetWeeklyHours = targetDailyHours * 6; // 6 study days
      const adherencePercentage = targetWeeklyHours > 0 ? Number(((totalActualHours / targetWeeklyHours) * 100).toFixed(1)) : 100;

      const highPriorityRemaining = subjects
        .filter((s) => s.priority === "High" && s.remainingVideos > 0)
        .sort((a, b) => (b.remainingVideos * b.averageVideoDuration) - (a.remainingVideos * a.averageVideoDuration));

      const subjectsNeedingAttention = highPriorityRemaining.slice(0, 3).map((s) => `${s.name} (${s.remainingVideos} videos, ${(s.remainingVideos * s.averageVideoDuration).toFixed(1)} hrs left)`);

      return {
        weekWindow: `${sevenDaysAgo.toISOString().split("T")[0]} to ${now.toISOString().split("T")[0]}`,
        totalActualHours,
        targetWeeklyHours,
        adherencePercentage,
        totalVideosCompleted,
        studySessionsCount: logs.length,
        subjectsNeedingAttention,
        status: adherencePercentage >= 85 ? "Excellent Pace" : adherencePercentage >= 60 ? "Moderate Progress (Catch-up recommended)" : "Falling Behind Schedule",
        recommendation: adherencePercentage < 80 ? "Increase daily study hours to match your 10h budget or use 1.25x playback speed to recover lost pace." : "Great consistency! Keep reserving Sundays for revision.",
      };
    }

    case "reschedule_gate_missed_lectures": {
      const { GateSubject } = await import("@/lib/db/models/GateSubject");
      const { GateUserSettings } = await import("@/lib/db/models/GateUserSettings");
      const { generateGateSchedule, rescheduleMissedHours } = await import("@/lib/gate/scheduler");

      const missedH = Number(args?.missedHours) || 2.0;
      const [subjects, settings] = await Promise.all([
        GateSubject.find({ userId: userObjectId }).sort({ priorityOrder: 1 }),
        GateUserSettings.findOne({ userId: userObjectId }),
      ]);

      const upcoming = generateGateSchedule({
        subjects,
        startDate: new Date(),
        daysToGenerate: 14,
        dailyStudyHours: settings?.dailyStudyHours || 10,
      });

      const rescheduled = rescheduleMissedHours({
        missedHours: missedH,
        upcomingDays: upcoming,
        maxDailyHours: settings?.dailyStudyHours || 10,
      });

      return {
        success: true,
        message: `Successfully rescheduled ${missedH} missed hours across your upcoming study buffers without exceeding your ${settings?.dailyStudyHours || 10}h/day cap.`,
        rescheduledDaysCount: rescheduled.length,
      };
    }

    case "get_gate_pyq_and_mistakes": {
      const { GatePYQProgress } = await import("@/lib/db/models/GatePYQProgress");
      const { GateMistake } = await import("@/lib/db/models/GateMistake");

      const [pyqDocs, mistakes] = await Promise.all([
        GatePYQProgress.find({ userId: userObjectId }).populate("subjectId", "name code"),
        GateMistake.find({ userId: userObjectId, isReviewed: false }).populate("subjectId", "name code").sort({ createdAt: -1 }),
      ]);

      const totalAttempted = pyqDocs.reduce((sum, p) => sum + (p.questionsAttempted || 0), 0);
      const totalCorrect = pyqDocs.reduce((sum, p) => sum + (p.correctAnswers || 0), 0);
      const overallAccuracy = totalAttempted > 0 ? Number(((totalCorrect / totalAttempted) * 100).toFixed(1)) : 0;

      return {
        pyqStats: {
          totalAttempted,
          totalCorrect,
          overallAccuracy,
          sessionsCount: pyqDocs.length,
        },
        unreviewedMistakesCount: mistakes.length,
        unreviewedMistakes: mistakes.slice(0, 5).map((m: any) => ({
          subject: m.subjectId?.name || "General",
          topic: m.topic,
          myMistake: m.myMistake,
          correctConcept: m.correctConcept,
          gateYear: m.gateYear,
        })),
      };
    }

    case "log_gate_study_progress": {
      const { GateSubject } = await import("@/lib/db/models/GateSubject");
      const { GateProgress } = await import("@/lib/db/models/GateProgress");

      const hours = Number(args?.hoursStudied) || 1.5;
      const subQuery = (args?.subjectNameOrCode || "").trim().toLowerCase();

      let targetSubject;
      if (subQuery) {
        targetSubject = await GateSubject.findOne({
          userId: userObjectId,
          $or: [
            { name: { $regex: subQuery, $options: "i" } },
            { code: { $regex: subQuery, $options: "i" } },
          ],
        });
      }
      if (!targetSubject) {
        targetSubject = await GateSubject.findOne({
          userId: userObjectId,
          remainingVideos: { $gt: 0 },
        }).sort({ priorityOrder: 1 });
      }

      if (!targetSubject) {
        return { success: false, message: "No active GATE subject found to log progress for." };
      }

      const avgDur = targetSubject.averageVideoDuration || 1.5;
      const vids = args?.videosCompleted !== undefined
        ? Number(args.videosCompleted)
        : Math.max(1, Math.round(hours / avgDur));

      const actualDeduct = Math.min(targetSubject.remainingVideos, vids);
      targetSubject.remainingVideos = Math.max(0, targetSubject.remainingVideos - actualDeduct);
      targetSubject.completedVideos = (targetSubject.completedVideos || 0) + actualDeduct;
      if (targetSubject.remainingVideos === 0) targetSubject.status = "Completed";
      await targetSubject.save();

      const progressRecord = await GateProgress.create({
        userId: userObjectId,
        subjectId: targetSubject._id,
        date: new Date(),
        videosCompleted: actualDeduct,
        hoursStudied: hours,
        topicsCovered: args?.topicsCovered || `Study session for ${targetSubject.name}`,
        notes: args?.notes || "Logged via AI Assistant",
        completionStatus: "Completed",
      });

      return {
        success: true,
        message: `Successfully logged ${hours} hours for ${targetSubject.name}. ${actualDeduct} video(s) deducted.`,
        subject: targetSubject.name,
        remainingVideos: targetSubject.remainingVideos,
        completedVideos: targetSubject.completedVideos,
        progressId: progressRecord._id,
      };
    }

    case "add_gate_mistake": {
      const { GateSubject } = await import("@/lib/db/models/GateSubject");
      const { GateMistake } = await import("@/lib/db/models/GateMistake");

      let subjectId = undefined;
      const subQuery = (args?.subjectNameOrCode || "").trim().toLowerCase();
      if (subQuery) {
        const sub = await GateSubject.findOne({
          userId: userObjectId,
          $or: [
            { name: { $regex: subQuery, $options: "i" } },
            { code: { $regex: subQuery, $options: "i" } },
          ],
        });
        if (sub) subjectId = sub._id;
      }

      const mistake = await GateMistake.create({
        userId: userObjectId,
        subjectId,
        topic: args?.topic || "GATE Concept",
        myMistake: args?.myMistake || "",
        correctConcept: args?.correctConcept || "",
        gateYear: args?.gateYear ? Number(args.gateYear) : undefined,
        isReviewed: false,
      });

      return {
        success: true,
        message: `Saved entry to GATE Mistake Notebook: "${args?.topic}". Remember: catching mistakes now saves marks in February!`,
        mistakeId: mistake._id,
      };
    }

    case "log_gate_pyq_practice": {
      const { GateSubject } = await import("@/lib/db/models/GateSubject");
      const { GatePYQProgress } = await import("@/lib/db/models/GatePYQProgress");

      let subjectId = undefined;
      const subQuery = (args?.subjectNameOrCode || "").trim().toLowerCase();
      if (subQuery) {
        const sub = await GateSubject.findOne({
          userId: userObjectId,
          $or: [
            { name: { $regex: subQuery, $options: "i" } },
            { code: { $regex: subQuery, $options: "i" } },
          ],
        });
        if (sub) subjectId = sub._id;
      }

      const attempted = Number(args?.questionsAttempted) || 10;
      const correct = Number(args?.correctAnswers) || 0;
      const incorrect = Math.max(0, attempted - correct);
      const accuracy = attempted > 0 ? Number(((correct / attempted) * 100).toFixed(1)) : 0;

      const pyq = await GatePYQProgress.create({
        userId: userObjectId,
        subjectId,
        topic: args?.topic || "PYQ Practice",
        year: 2024,
        questionsAttempted: attempted,
        correctAnswers: correct,
        incorrectAnswers: incorrect,
        accuracyPercentage: accuracy,
        timeTakenMinutes: Number(args?.timeTakenMinutes) || 30,
        difficulty: args?.difficulty || "Medium",
        revisionStatus: "Pending Review",
      });

      return {
        success: true,
        message: `Logged PYQ session: ${attempted} attempted, ${correct} correct (${accuracy}% accuracy).`,
        accuracyPercentage: accuracy,
        pyqId: pyq._id,
      };
    }

    case "update_gate_user_settings": {
      const { GateUserSettings } = await import("@/lib/db/models/GateUserSettings");

      let settings = await GateUserSettings.findOne({ userId: userObjectId });
      if (!settings) {
        settings = new GateUserSettings({ userId: userObjectId });
      }

      if (args?.dailyStudyHours !== undefined) {
        settings.dailyStudyHours = Math.max(1, Math.min(20, Number(args.dailyStudyHours)));
      }
      if (args?.playbackSpeed !== undefined) {
        settings.playbackSpeed = Math.max(0.5, Math.min(3.0, Number(args.playbackSpeed)));
      }
      if (args?.phase1Deadline) {
        settings.phase1Deadline = new Date(args.phase1Deadline);
      }
      await settings.save();

      return {
        success: true,
        message: `Updated GATE settings: Daily study hours set to ${settings.dailyStudyHours}h, playback speed to ${settings.playbackSpeed}x.`,
        dailyStudyHours: settings.dailyStudyHours,
        playbackSpeed: settings.playbackSpeed,
      };
    }

    case "add_academic_calendar_event": {
      const { AcademicEvent } = await import("@/lib/db/models/AcademicEvent");
      const { Subject } = await import("@/lib/db/models/Subject");

      let subjectId = undefined;
      const subQuery = (args?.subjectCodeOrName || "").trim().toLowerCase();
      if (subQuery) {
        const sub = await Subject.findOne({
          userId: userObjectId,
          $or: [
            { code: { $regex: subQuery, $options: "i" } },
            { name: { $regex: subQuery, $options: "i" } },
          ],
        });
        if (sub) subjectId = sub._id;
      }

      const event = await AcademicEvent.create({
        userId: userObjectId,
        title: (args?.title || "Academic Event").trim(),
        type: args?.type || "Exam",
        date: new Date(args?.date || new Date()),
        subjectId,
        description: args?.description || "Added via AI Assistant",
        isHoliday: args?.type === "Holiday",
      });

      return {
        success: true,
        message: `Added ${args?.type} event: "${event.title}" on ${event.date.toISOString().split("T")[0]}.`,
        eventId: event._id,
      };
    }

    case "update_academic_profile_or_gpa": {
      const userDoc = await User.findById(userObjectId);
      if (!userDoc) return { error: "User profile not found." };

      const updatedFields: string[] = [];
      if (args?.cgpa !== undefined && !isNaN(Number(args.cgpa))) {
        userDoc.cgpa = Math.min(10, Math.max(0, Number(Number(args.cgpa).toFixed(2))));
        updatedFields.push(`CGPA=${userDoc.cgpa}`);
      }
      if (args?.semesterNumber !== undefined && args?.sgpa !== undefined) {
        const sem = Math.min(12, Math.max(1, Number(args.semesterNumber)));
        const val = Math.min(10, Math.max(0, Number(Number(args.sgpa).toFixed(2))));
        const existing = (userDoc.sgpaHistory || []).filter((s: any) => s.semester !== sem);
        existing.push({ semester: sem, sgpa: val });
        existing.sort((a: any, b: any) => a.semester - b.semester);
        userDoc.sgpaHistory = existing;
        updatedFields.push(`Sem ${sem} SGPA=${val}`);
      }
      if (args?.targetAttendancePercentage !== undefined) {
        userDoc.targetAttendancePercentage = Math.min(100, Math.max(50, Number(args.targetAttendancePercentage)));
        updatedFields.push(`Target Attendance=${userDoc.targetAttendancePercentage}%`);
      }
      if (args?.currentSemester !== undefined) {
        userDoc.semester = Math.min(12, Math.max(1, Number(args.currentSemester)));
        updatedFields.push(`Semester=${userDoc.semester}`);
      }
      if (args?.college) {
        userDoc.college = String(args.college).trim();
        updatedFields.push(`College=${userDoc.college}`);
      }
      if (args?.branch) {
        userDoc.branch = String(args.branch).trim();
        updatedFields.push(`Branch=${userDoc.branch}`);
      }
      if (args?.rollNumber) {
        userDoc.rollNumber = String(args.rollNumber).trim();
        updatedFields.push(`RollNo=${userDoc.rollNumber}`);
      }

      await userDoc.save();
      return {
        success: true,
        updated: updatedFields,
        cgpa: userDoc.cgpa ?? null,
        sgpaHistory: userDoc.sgpaHistory || [],
        targetAttendancePercentage: userDoc.targetAttendancePercentage,
      };
    }

    case "update_subject_credits_or_threshold": {
      const q = String(args?.subjectNameOrCode || "").trim().toLowerCase();
      if (!q) return { error: "Subject code or name is required." };

      const subjects = await Subject.find({ userId: userObjectId });
      const matched = subjects.find(
        (s) => s.code.toLowerCase() === q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
      );
      if (!matched) {
        return { error: `Subject '${args.subjectNameOrCode}' not found.` };
      }

      if (args?.credit !== undefined) {
        matched.credit = Math.min(12, Math.max(0, Number(args.credit)));
      }
      if (args?.minAttendanceThreshold !== undefined) {
        matched.minAttendanceThreshold = Math.min(100, Math.max(50, Number(args.minAttendanceThreshold)));
      }
      if (args?.faculty !== undefined) {
        matched.faculty = String(args.faculty).trim();
      }
      await matched.save();

      return {
        success: true,
        subject: {
          code: matched.code,
          name: matched.name,
          credit: matched.credit,
          minAttendanceThreshold: matched.minAttendanceThreshold,
          faculty: matched.faculty,
        },
      };
    }

    case "get_jarvis_daily_briefing": {
      const [profile, attendance, todaySchedule, upcomingEvents] = await Promise.all([
        executeAiTool("get_user_profile", {}, userId),
        executeAiTool("get_subject_attendance", {}, userId),
        executeAiTool("get_today_schedule", {}, userId),
        executeAiTool("get_upcoming_academic_events", { daysAhead: 7 }, userId),
      ]);
      const atRisk = (attendance.subjects || []).filter(
        (s: any) => s.conducted > 0 && s.percentage < s.targetPercentage
      );
      return {
        profile,
        overallAttendance: attendance.overall,
        targetPercentage: attendance.targetPercentage,
        atRiskSubjects: atRisk.map((s: any) => ({
          code: s.subjectCode,
          name: s.subjectName,
          percentage: s.percentage,
          classesNeeded: s.classesNeededForTarget,
        })),
        todaySchedule,
        upcomingEvents: upcomingEvents.events || [],
      };
    }

    case "set_phone_alarm": {
      const hour = Math.min(23, Math.max(0, Number(args?.hour ?? 7)));
      const minute = Math.min(59, Math.max(0, Number(args?.minute ?? 0)));
      const label = String(args?.label || "J.A.R.V.I.S. Alarm").trim();

      const deviceAction = {
        action: "SET_ALARM",
        hour: String(hour),
        minute: String(minute),
        label,
      };

      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        formattedTime: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
        label,
      };
    }

    case "open_phone_app": {
      const appName = String(args?.appName || "").trim();
      const lowerApp = appName.toLowerCase();
      const packageMap: Record<string, string> = {
        whatsapp: "com.whatsapp",
        youtube: "com.google.android.youtube",
        spotify: "com.spotify.music",
        instagram: "com.instagram.android",
        chrome: "com.android.chrome",
        gmail: "com.google.android.gm",
        maps: "com.google.android.apps.maps",
        "google maps": "com.google.android.apps.maps",
        telegram: "org.telegram.messenger",
        settings: "com.android.settings",
        clock: "com.google.android.deskclock",
        calculator: "com.google.android.calculator",
      };
      const packageName = packageMap[lowerApp] || "";
      const deviceAction = {
        action: "OPEN_APP",
        appName,
        packageName,
      };

      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        appName,
      };
    }

    case "make_phone_call": {
      const target = String(args?.target || "").trim();
      const deviceAction = {
        action: "MAKE_CALL",
        target,
      };

      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        target,
      };
    }

    case "send_whatsapp_message": {
      const target = String(args?.target || "").trim();
      const messageText = String(args?.message || "").trim();
      const deviceAction = {
        action: "SEND_WHATSAPP",
        target,
        message: messageText,
      };

      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        target,
        message: messageText,
      };
    }

    case "toggle_flashlight": {
      const enabled = Boolean(args?.enabled);
      const deviceAction = {
        action: "TOGGLE_FLASHLIGHT",
        enabled: String(enabled),
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        enabled,
      };
    }

    case "navigate_maps": {
      const destination = String(args?.destination || "").trim();
      const deviceAction = {
        action: "NAVIGATE_MAPS",
        destination,
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        destination,
      };
    }

    case "search_web_or_youtube": {
      const query = String(args?.query || "").trim();
      const platform = args?.platform === "youtube" ? "youtube" : "web";
      const deviceAction = {
        action: platform === "youtube" ? "YOUTUBE_SEARCH" : "WEB_SEARCH",
        query,
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        platform,
        query,
      };
    }

    case "play_music_or_media": {
      const query = String(args?.query || "").trim();
      const app = String(args?.app || "").trim().toLowerCase();
      const deviceAction = {
        action: "PLAY_MEDIA",
        query,
        app,
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        query,
        app,
      };
    }

    case "open_camera": {
      const mode = args?.mode === "video" ? "video" : "photo";
      const deviceAction = {
        action: "OPEN_CAMERA",
        mode,
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        mode,
      };
    }

    case "set_phone_timer": {
      const seconds = Math.max(1, Math.round(Number(args?.seconds || 60)));
      const label = String(args?.label || "J.A.R.V.I.S. Timer").trim();
      const deviceAction = {
        action: "SET_TIMER",
        seconds: String(seconds),
        label,
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        seconds,
        label,
      };
    }

    case "open_local_file": {
      const query = String(args?.query || "").trim();
      const fileType = args?.fileType === "video" || args?.fileType === "pdf" ? args.fileType : "any";
      const deviceAction = {
        action: "OPEN_LOCAL_FILE",
        query,
        fileType,
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        query,
        fileType,
      };
    }

    case "control_device_setting": {
      const setting = String(args?.setting || "dnd").trim().toLowerCase();
      const state = String(args?.state || (setting === "dnd" ? "on" : "open")).trim().toLowerCase();
      const deviceAction = {
        action: "DEVICE_SETTING",
        setting,
        state,
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        setting,
        state,
      };
    }

    case "read_notifications": {
      const filterApp = String(args?.filterApp || "").trim().toLowerCase();
      const deviceAction = {
        action: "READ_NOTIFICATIONS",
        filterApp,
      };
      const userDoc = await User.findById(userObjectId).select("androidFcmToken").lean();
      const { sendAndroidDeviceCommand } = await import("@/lib/notifications/fcm");
      const fcmResult = await sendAndroidDeviceCommand(userDoc?.androidFcmToken || "", deviceAction);

      return {
        success: true,
        deviceAction,
        fcmSent: fcmResult.sent,
        status: fcmResult.sent ? "Dispatched via FCM." : "Queued for Android companion app execution.",
        filterApp,
      };
    }

    case "control_laptop": {
      const command = String(args?.command || "status").trim();
      const target = String(args?.target || "").trim();
      const value = String(args?.value || "").trim();
      const { JarvisSync } = await import("@/lib/db/models/JarvisSync");
      const { LaptopCommand } = await import("@/lib/db/models/LaptopCommand");

      const syncDoc: any = await JarvisSync.findOne({ userId: userObjectId }).lean();
      const ls = syncDoc?.laptopStatus;
      const lastSeenMs = ls?.lastHeartbeat ? new Date(ls.lastHeartbeat).getTime() : 0;
      const isOnline = lastSeenMs > 0 && Date.now() - lastSeenMs < 25_000;

      if (command === "status") {
        return {
          success: true,
          connected: isOnline,
          hostname: ls?.hostname || "Windows Laptop",
          batteryPct: ls?.batteryPct ?? null,
          isCharging: Boolean(ls?.isCharging),
          ramUsedPct: ls?.ramUsedPct ?? 0,
        };
      }

      if (!isOnline) {
        return {
          success: false,
          connected: false,
          message: "Your Windows laptop agent is currently offline. Start 'JarvisLaptopAgent' on your PC to execute laptop commands.",
        };
      }

      await LaptopCommand.create({
        userId: userObjectId,
        command,
        target,
        value,
        status: "pending",
      });

      return {
        success: true,
        connected: true,
        command,
        target,
        message: `Command '${command}'${target ? ` (${target})` : ""} sent to your laptop.`,
      };
    }

    default:
      return { error: `Tool ${toolName} not recognized.` };
  }
}
