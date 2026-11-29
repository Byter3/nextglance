package com.nextspace.app;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import static org.junit.Assert.*;

public class NativeDiagnosticExportTest {
    private static final byte[] REPORT = "{\"events\":[]}".getBytes(StandardCharsets.UTF_8);

    @Test public void outputIsFlushedAndClosedBeforeByteForByteVerification() throws Exception {
        byte[] report = ("{\"events\":[" + "0,".repeat(9000) + "1]}").getBytes(StandardCharsets.UTF_8);
        AtomicBoolean flushed = new AtomicBoolean(), closed = new AtomicBoolean();
        ByteArrayOutputStream output = new ByteArrayOutputStream() {
            @Override public void flush() { flushed.set(true); }
            @Override public void close() { closed.set(true); }
        };
        NativeDiagnosticExport.writeVerified(report, () -> output, () -> {
            assertTrue(flushed.get()); assertTrue(closed.get());
            return new ByteArrayInputStream(output.toByteArray());
        }, () -> {});
        assertArrayEquals(report, output.toByteArray());
    }

    @Test public void aProviderReturningZeroOrDifferentBytesCannotReportSuccess() {
        byte[] altered = REPORT.clone(); altered[altered.length - 1] = ' ';
        for (byte[] stored : List.of(new byte[0], Arrays.copyOf(REPORT, REPORT.length - 1), altered, Arrays.copyOf(REPORT, REPORT.length + 1))) {
            assertThrows(IOException.class, () -> NativeDiagnosticExport.writeVerified(REPORT, ByteArrayOutputStream::new, () -> new ByteArrayInputStream(stored), () -> {}));
        }
        assertThrows(IOException.class, () -> NativeDiagnosticExport.writeVerified(REPORT, () -> null, () -> failRead(), () -> {}));
        assertThrows(IOException.class, () -> NativeDiagnosticExport.writeVerified(REPORT, ByteArrayOutputStream::new, () -> null, () -> {}));
        assertThrows(IOException.class, () -> NativeDiagnosticExport.writeVerified(new byte[0], () -> { fail("Empty export opened destination"); return null; }, () -> failRead(), () -> {}));
    }

    private static ByteArrayInputStream failRead() { fail("Readback should not run"); return null; }
}
