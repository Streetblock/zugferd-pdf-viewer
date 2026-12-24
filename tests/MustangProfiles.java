import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import org.mustangproject.validator.ZUGFeRDValidator;

/** Development only. One JVM, fresh validator per XML, private working directory. */
class MustangProfiles {
    public static void main(String[] args) throws Exception {
        for (int i = 0; i < Integer.parseInt(args[0]); i++) {
            var input = Path.of(i + ".xml");
            var digest = MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(input));
            var validator = new ZUGFeRDValidator();
            validator.disableNotices(); // Same B2B configuration as tools/Validate.java.
            var report = validator.validate(input.toString());
            Files.writeString(Path.of(i + "-" + HexFormat.of().formatHex(digest) + ".xml"), report);
        }
    }
}
