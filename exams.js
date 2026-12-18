const exams = {
  "START HERE – Student Guide": [
    {
      q: "What is the name of this academy?",
      options: ["English Somali Academy", "London Academy", "School Academy", "English House"],
      answer: 0
    },
    {
      q: "What is the first section of the course?",
      options: ["Advanced English", "START HERE – Student Guide", "Grammar", "Speaking"],
      answer: 1
    },
    {
      q: "What should a student do first?",
      options: ["Skip all lessons", "Start from the first section", "Take the final exam", "Leave the course"],
      answer: 1
    },
    {
      q: "How should students follow the lessons?",
      options: ["In order", "Randomly", "Only the last lesson", "Skip difficult lessons"],
      answer: 0
    },
    {
      q: "What should a student do after completing all lessons in a section?",
      options: ["Stop studying", "Take the section exam", "Delete the course", "Start from the beginning"],
      answer: 1
    },
    {
      q: "How many options does each exam question have?",
      options: ["Two", "Three", "Four", "Five"],
      answer: 2
    },
    {
      q: "How many points is each correct answer worth?",
      options: ["2", "5", "10", "20"],
      answer: 1
    },
    {
      q: "What is the total score of a 20-question exam?",
      options: ["50", "80", "100", "120"],
      answer: 2
    },
    {
      q: "What score is needed to pass?",
      options: ["50%", "Exactly 50%", "More than 50%", "Less than 50%"],
      answer: 2
    },
    {
      q: "Does a score of exactly 50% pass?",
      options: ["Yes", "No", "Always", "Only in the first section"],
      answer: 1
    },
    {
      q: "What happens when a student fails an exam?",
      options: ["The next section opens", "The student can retake the exam", "The account is deleted", "All lessons disappear"],
      answer: 1
    },
    {
      q: "Can an administrator approve a student who failed?",
      options: ["Yes", "No", "Only after one year", "Never"],
      answer: 0
    },
    {
      q: "What happens when a student completes a lesson?",
      options: ["Progress is saved", "The course is deleted", "The exam is cancelled", "The account is blocked"],
      answer: 0
    },
    {
      q: "Can a student skip locked sections?",
      options: ["Yes, always", "No, they must follow the course order", "Only by clicking twice", "Yes, without permission"],
      answer: 1
    },
    {
      q: "What should a student do if they leave the course and return later?",
      options: ["Start a new account", "Continue from saved progress", "Delete previous progress", "Take every exam again"],
      answer: 1
    },
    {
      q: "Who can help when a student has an account problem?",
      options: ["The administrator", "A random student", "Nobody", "A shopkeeper"],
      answer: 0
    },
    {
      q: "Why should students complete lessons?",
      options: ["To build their knowledge", "To avoid learning", "To delete their account", "To skip exams"],
      answer: 0
    },
    {
      q: "What should students do before taking an exam?",
      options: ["Study and complete the section lessons", "Skip the lessons", "Close their account", "Choose random answers"],
      answer: 0
    },
    {
      q: "What does a locked section mean?",
      options: ["It is not available yet", "It has been deleted", "The course is finished", "The student has passed it"],
      answer: 0
    },
    {
      q: "What is the main goal of this academy?",
      options: ["To help students learn English", "To teach driving", "To sell clothes", "To teach cooking"],
      answer: 0
    }
  ],

  "01 Beginner English": [],
  "02 Elementary English": [],
  "03 Intermediate English": [],
  "04 Upper-Intermediate English": [],
  "05 Advanced English": [],
  "06 Complete Grammar": [],
  "07 Speaking & Listening": [],
  "08 Exercises & Exams": []
};

function getExam(section) {
  return exams[section] || [];
}

module.exports = { exams, getExam };
