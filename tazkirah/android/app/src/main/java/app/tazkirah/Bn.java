package app.tazkirah;

import java.util.Calendar;
import java.util.GregorianCalendar;

/** Bengali digits and clock times for the native notifications and screens. */
final class Bn {

    private static final String DIGITS = "০১২৩৪৫৬৭৮৯";

    private Bn() {}

    /** Every ASCII digit of {@code s} as a Bengali one. */
    static String digits(String s) {
        StringBuilder out = new StringBuilder(s.length());
        for (char c : s.toCharArray()) out.append(c >= '0' && c <= '9' ? DIGITS.charAt(c - '0') : c);
        return out.toString();
    }

    static String number(long n) {
        return digits(Long.toString(n));
    }

    /** "৪:০৫": the time of {@code at} on the phone's clock, 12-hour, as the app writes it (bnTime). */
    static String clock(long at) {
        Calendar time = new GregorianCalendar();
        time.setTimeInMillis(at);
        int hour = time.get(Calendar.HOUR);
        int minute = time.get(Calendar.MINUTE);
        return digits((hour == 0 ? 12 : hour) + ":" + (minute < 10 ? "0" : "") + minute);
    }
}
